import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml } from '../../src/parser/html.js';
import { auditPerformance } from '../../src/rules/performance.js';
import type { RuleContext } from '../../src/rules/context.js';
import type { LoadedPage } from '../../src/types.js';

function makeContext(
  html: string,
  overrides?: {
    page?: Partial<LoadedPage>;
    checkLocalAsset?: RuleContext['checkLocalAsset'];
    probeRemoteUrl?: RuleContext['probeRemoteUrl'];
  }
): RuleContext {
  return {
    page: {
      sourceType: 'local',
      target: 'index.html',
      file: 'index.html',
      html,
      byteLength: Buffer.byteLength(html),
      ...overrides?.page,
    },
    doc: parseHtml(html),
    options: {},
    checkLocalAsset: overrides?.checkLocalAsset ?? (async () => ({ exists: true, byteLength: 50_000 })),
    probeRemoteUrl: overrides?.probeRemoteUrl ?? (async () => ({ ok: true, status: 200, contentLength: 50_000 })),
  };
}

test('auditPerformance detects large images, unoptimized formats, blocking scripts, HTML size, and inline base64 bloat', async () => {
  const bigBase64 = 'data:image/png;base64,' + 'A'.repeat(35 * 1024);
  const html = `<html><head>
    <script src="/blocking.js"></script>
    <script src="/ok.js" defer></script>
  </head><body>
    <img src="/heavy.png" width="100" height="100">
    <img src="/giant.bmp" width="100" height="100">
    <img src="${bigBase64}" width="100" height="100" loading="lazy">
  </body></html>`;

  const findings = await auditPerformance(
    makeContext(html, {
      page: { byteLength: 250 * 1024 },
      checkLocalAsset: async (ref) => {
        if (ref.includes('heavy.png')) return { exists: true, byteLength: 600 * 1024 };
        if (ref.includes('giant.bmp')) return { exists: true, byteLength: 1_200 * 1024 };
        return { exists: true, byteLength: 10_000 };
      },
    })
  );

  assert.ok(findings.some((f) => f.ruleId === 'perf/image-too-large' && f.severity === 'warn'));
  assert.ok(findings.some((f) => f.ruleId === 'perf/image-too-large' && f.severity === 'error'));
  assert.ok(findings.some((f) => f.ruleId === 'perf/unoptimized-image-format' && f.severity === 'warn'));
  assert.equal(findings.filter((f) => f.ruleId === 'perf/render-blocking-script').length, 1);
  assert.ok(findings.some((f) => f.ruleId === 'perf/html-too-large' && f.severity === 'warn'));
  assert.ok(findings.some((f) => f.ruleId === 'perf/inline-base64-bloat' && f.severity === 'warn'));
});

test('auditPerformance aggregates missing dimensions and missing lazy when more than 3 images match', async () => {
  const imgs = Array.from({ length: 6 }, (_, i) => `<img src="/img${i}.jpg">`).join('\n');
  const html = `<html><body>${imgs}</body></html>`;

  const findings = await auditPerformance(makeContext(html));
  const missingDims = findings.filter((f) => f.ruleId === 'perf/image-missing-dimensions');
  const missingLazy = findings.filter((f) => f.ruleId === 'perf/image-missing-lazy');

  assert.equal(missingDims.length, 1);
  assert.match(missingDims[0].message, /6/);
  // 3rd+ images => 4 images (index 2..5) > 3 => aggregated into 1 finding
  assert.equal(missingLazy.length, 1);
  assert.match(missingLazy[0].message, /4/);
});

test('auditPerformance probes remote images concurrently rather than sequentially', async () => {
  const imgs = Array.from({ length: 6 }, (_, i) => `<img src="/img${i}.jpg" width="10" height="10" loading="lazy">`).join('\n');
  const html = `<html><body>${imgs}</body></html>`;
  let inFlight = 0;
  let maxInFlight = 0;

  await auditPerformance(
    makeContext(html, {
      page: { sourceType: 'remote', url: 'https://example.com/' },
      probeRemoteUrl: async () => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 25));
        inFlight--;
        return { ok: true, status: 200, contentLength: 1000 };
      },
    })
  );

  assert.ok(maxInFlight > 1, `Expected concurrent probes, got maxInFlight=${maxInFlight}`);
});
