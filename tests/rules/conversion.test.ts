import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml } from '../../src/parser/html.js';
import { auditConversion } from '../../src/rules/conversion.js';
import type { RuleContext } from '../../src/rules/context.js';
import type { AuditOptions, LoadedPage } from '../../src/types.js';

function makeContext(
  html: string,
  overrides?: {
    page?: Partial<LoadedPage>;
    options?: AuditOptions;
    checkLocalAsset?: RuleContext['checkLocalAsset'];
    probeRemoteUrl?: RuleContext['probeRemoteUrl'];
  }
): RuleContext {
  return {
    page: {
      sourceType: 'local',
      target: 'index.html',
      file: 'index.html',
      baseDir: '/virtual',
      html,
      byteLength: Buffer.byteLength(html),
      ...overrides?.page,
    },
    doc: parseHtml(html),
    options: overrides?.options ?? {},
    checkLocalAsset: overrides?.checkLocalAsset ?? (async () => ({ exists: true, byteLength: 100 })),
    probeRemoteUrl: overrides?.probeRemoteUrl ?? (async () => ({ ok: true, status: 200 })),
  };
}

test('auditConversion validates WhatsApp phone numbers and text encoding', async () => {
  const html = `<html><body>
    <a href="https://wa.me/abc">Invalid</a>
    <a href="https://wa.me/11999998888?text=Ola mundo">Missing DDI & unencoded</a>
    <a href="https://wa.me/5511999998888?text=Ola%20mundo">Valid</a>
  </body></html>`;

  const findings = await auditConversion(makeContext(html));
  const invalidErrors = findings.filter((f) => f.ruleId === 'conversion/whatsapp-invalid-phone' && f.severity === 'error');
  const invalidWarns = findings.filter((f) => f.ruleId === 'conversion/whatsapp-invalid-phone' && f.severity === 'warn');
  const textWarns = findings.filter((f) => f.ruleId === 'conversion/whatsapp-unencoded-text');

  assert.equal(invalidErrors.length, 1);
  assert.equal(invalidWarns.length, 1);
  assert.equal(textWarns.length, 1);
});

test('auditConversion catches dead anchors while allowing JS/modal toggles', async () => {
  const html = `<html><body>
    <a href="">Empty</a>
    <a href="javascript:void(0)">Void</a>
    <a href="#">Bare Hash</a>
    <a href="#" onclick="openModal()">JS Modal</a>
    <a href="#" data-bs-toggle="modal">Bootstrap Modal</a>
  </body></html>`;

  const findings = await auditConversion(makeContext(html));
  const dead = findings.filter((f) => f.ruleId === 'conversion/dead-anchor');
  assert.equal(dead.length, 3);
});

test('auditConversion catches broken local assets, mixed content, missing form action, and UTM hint', async () => {
  const html = `<html><head>
    <script src="http://cdn.example.com/tracker.js"></script>
  </head><body>
    <img src="./missing.png" alt="Missing">
    <form method="post"><input type="email" name="email"></form>
  </body></html>`;

  const findings = await auditConversion(
    makeContext(html, {
      page: { sourceType: 'remote', url: 'https://landing.example.com/' },
      checkLocalAsset: async (ref) => ({ exists: !ref.includes('missing.png'), byteLength: 100 }),
    })
  );
  // In remote mode broken-local-asset is skipped; verify mixed-content is error, form-missing-action, utm-preservation-hint
  assert.ok(findings.some((f) => f.ruleId === 'conversion/mixed-content' && f.severity === 'error'));
  assert.ok(findings.some((f) => f.ruleId === 'conversion/form-missing-action' && f.severity === 'warn'));
  assert.ok(findings.some((f) => f.ruleId === 'conversion/utm-preservation-hint' && f.severity === 'info'));

  // Now test local mode for broken-local-asset & warn-level mixed-content
  const localFindings = await auditConversion(
    makeContext(html, {
      page: { sourceType: 'local' },
      checkLocalAsset: async (ref) => ({ exists: !ref.includes('missing.png'), byteLength: 100 }),
    })
  );
  assert.ok(localFindings.some((f) => f.ruleId === 'conversion/broken-local-asset' && f.severity === 'error'));
  assert.ok(localFindings.some((f) => f.ruleId === 'conversion/mixed-content' && f.severity === 'warn'));
});

test('auditConversion probes outbound links only when checkLinks is true', async () => {
  const html = `<html><body><a href="https://example.com/broken">Broken</a></body></html>`;

  const withoutFlag = await auditConversion(
    makeContext(html, {
      options: { checkLinks: false },
      probeRemoteUrl: async () => ({ ok: false, status: 404 }),
    })
  );
  assert.equal(withoutFlag.some((f) => f.ruleId === 'conversion/broken-remote-link'), false);

  const withFlag = await auditConversion(
    makeContext(html, {
      options: { checkLinks: true },
      probeRemoteUrl: async () => ({ ok: false, status: 404 }),
    })
  );
  assert.ok(withFlag.some((f) => f.ruleId === 'conversion/broken-remote-link' && f.severity === 'error'));
});
