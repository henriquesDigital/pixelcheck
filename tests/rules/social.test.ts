import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml } from '../../src/parser/html.js';
import { auditSocial } from '../../src/rules/social.js';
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

test('auditSocial flags missing OG/Twitter tags', async () => {
  const findings = await auditSocial(makeContext('<html><head></head><body></body></html>'));
  const ids = new Set(findings.map((f) => f.ruleId));

  assert.ok(ids.has('social/missing-og-title'));
  assert.ok(ids.has('social/missing-og-description'));
  assert.ok(ids.has('social/missing-og-image'));
  assert.ok(ids.has('social/missing-og-url'));
  assert.ok(ids.has('social/missing-twitter-card'));
});

test('auditSocial flags relative og:image, http og:image, unsupported format, and large size', async () => {
  const htmlRel = `<html><head>
    <meta property="og:title" content="Title">
    <meta property="og:description" content="Desc">
    <meta property="og:url" content="https://example.com/">
    <meta name="twitter:card" content="summary_large_image">
    <meta property="og:image" content="/og-cover.webp">
  </head></html>`;

  const relFindings = await auditSocial(
    makeContext(htmlRel, {
      checkLocalAsset: async () => ({ exists: true, byteLength: 400 * 1024 }),
    })
  );
  const relIds = new Set(relFindings.map((f) => f.ruleId));
  assert.ok(relIds.has('social/og-image-relative'));
  assert.ok(relIds.has('social/og-image-format'));
  assert.ok(relFindings.some((f) => f.ruleId === 'social/og-image-too-large' && f.severity === 'warn'));

  const htmlHttp = `<html><head>
    <meta property="og:title" content="Title">
    <meta property="og:description" content="Desc">
    <meta property="og:url" content="https://example.com/">
    <meta name="twitter:card" content="summary_large_image">
    <meta property="og:image" content="http://example.com/og.svg">
  </head></html>`;

  const remoteFindings = await auditSocial(
    makeContext(htmlHttp, {
      page: { sourceType: 'remote', url: 'https://example.com/' },
      probeRemoteUrl: async () => ({ ok: true, status: 200, contentLength: 1_500_000 }),
    })
  );
  const remIds = new Set(remoteFindings.map((f) => f.ruleId));
  assert.ok(remIds.has('social/og-image-http'));
  assert.ok(remIds.has('social/og-image-format'));
  assert.ok(remoteFindings.some((f) => f.ruleId === 'social/og-image-too-large' && f.severity === 'error'));
});
