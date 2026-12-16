import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml } from '../../src/parser/html.js';
import { auditSeoSecurity, redactSecret } from '../../src/rules/seo-security.js';
import type { RuleContext } from '../../src/rules/context.js';
import type { LoadedPage } from '../../src/types.js';

function makeContext(html: string, pageOverrides?: Partial<LoadedPage>): RuleContext {
  return {
    page: {
      sourceType: 'local',
      target: 'index.html',
      file: 'index.html',
      html,
      byteLength: Buffer.byteLength(html),
      ...pageOverrides,
    },
    doc: parseHtml(html),
    options: {},
    checkLocalAsset: async () => ({ exists: true, byteLength: 100 }),
    probeRemoteUrl: async () => ({ ok: true, status: 200 }),
  };
}

test('auditSeoSecurity detects all SEO gaps including noindex meta/header and alt aggregation', async () => {
  const imgs = Array.from({ length: 5 }, (_, i) => `<img src="/a${i}.jpg">`).join('\n');
  const html = `<html><head>
    <meta name="robots" content="noindex, nofollow">
  </head><body>
    ${imgs}
    <img src="/deco.png" alt="">
  </body></html>`;

  const findings = await auditSeoSecurity(makeContext(html));
  const ids = new Set(findings.map((f) => f.ruleId));

  assert.ok(ids.has('seo/missing-title'));
  assert.ok(ids.has('seo/missing-description'));
  assert.ok(ids.has('seo/accidental-noindex'));
  assert.ok(ids.has('seo/missing-h1'));
  assert.ok(ids.has('seo/missing-viewport'));
  assert.ok(ids.has('seo/missing-lang'));
  assert.ok(ids.has('seo/missing-canonical'));
  assert.ok(ids.has('seo/missing-favicon'));

  const altFindings = findings.filter((f) => f.ruleId === 'seo/image-missing-alt');
  assert.equal(altFindings.length, 1);
  assert.match(altFindings[0].message, /5/);

  // Header X-Robots-Tag noindex + title/description lengths + multiple H1
  const html2 = `<html lang="en"><head>
    <title>Short</title>
    <meta name="description" content="Too short">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="canonical" href="https://example.com/">
    <link rel="icon" href="/favicon.ico">
  </head><body><h1>One</h1><h1>Two</h1></body></html>`;
  const findings2 = await auditSeoSecurity(
    makeContext(html2, {
      sourceType: 'remote',
      url: 'http://example.com/',
      headers: { 'x-robots-tag': 'noindex' },
    })
  );
  const ids2 = new Set(findings2.map((f) => f.ruleId));
  assert.ok(ids2.has('seo/title-length'));
  assert.ok(ids2.has('seo/description-length'));
  assert.ok(ids2.has('seo/accidental-noindex'));
  assert.ok(ids2.has('seo/multiple-h1'));
  assert.ok(ids2.has('security/no-https'));
  assert.ok(ids2.has('security/missing-headers'));
});

test('auditSeoSecurity detects leaked secrets and ALWAYS redacts them', async () => {
  const metaToken = 'EAABsbCS1iHgBA' + 'Z9x8y7w6v5u4t3s2r1q0p9o8n7m6l5k4';
  const stripeKey = 'sk_live_' + '51AbCdEfGhIjKlMnOpQrStUvWxYz';
  const openaiKey = 'sk-proj-' + 'abcdefghijklmnopqrstuvwxyz123456';
  const awsKey = 'AKIAIOSFODNN7EXAMPLE';
  const githubPat = 'ghp_' + '1234567890abcdefghijklmnopqrstuvwxyz';

  const html = `<html lang="en"><head>
    <title>Valid Landing Page Title Here</title>
    <meta name="description" content="A very nice and complete landing page description that exceeds fifty characters easily.">
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head><body>
    <h1>Offer</h1>
    <script>
      const fb = "${metaToken}";
      const st = "${stripeKey}";
      const oa = "${openaiKey}";
      const aw = "${awsKey}";
      const gh = "${githubPat}";
    </script>
  </body></html>`;

  const findings = await auditSeoSecurity(makeContext(html));
  const secrets = findings.filter((f) => f.ruleId === 'security/leaked-secret');
  assert.equal(secrets.length, 5);

  for (const secret of [metaToken, stripeKey, openaiKey, awsKey, githubPat]) {
    for (const f of secrets) {
      assert.equal(f.evidence?.includes(secret), false, `Raw secret leaked in evidence!`);
      assert.equal(f.message.includes(secret), false, `Raw secret leaked in message!`);
    }
  }
  assert.equal(redactSecret(stripeKey), 'sk_live_****WxYz');
});
