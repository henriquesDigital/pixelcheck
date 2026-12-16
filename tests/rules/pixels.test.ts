import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml } from '../../src/parser/html.js';
import { auditPixels } from '../../src/rules/pixels.js';
import type { RuleContext } from '../../src/rules/context.js';

function makeContext(html: string): RuleContext {
  return {
    page: {
      sourceType: 'local',
      target: 'index.html',
      file: 'index.html',
      html,
      byteLength: Buffer.byteLength(html),
    },
    doc: parseHtml(html),
    options: {},
    checkLocalAsset: async () => ({ exists: true, byteLength: 100 }),
    probeRemoteUrl: async () => ({ ok: true, status: 200 }),
  };
}

test('auditPixels detects all 9 platforms and ignores commented-out pixels', () => {
  const html = `<!doctype html><html><head>
    <!-- <script>fbq('init', '999999999999999');</script> -->
    <script src="https://www.googletagmanager.com/gtag/js?id=G-ABC1234567" async></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('consent', 'default', { ad_storage: 'denied' });
      gtag('config', 'G-ABC1234567');
      gtag('config', 'AW-987654321');
      fbq('init', '111222333444555');
      fbq('track', 'PageView');
      ttq.load('C1234567890ABCDEF');
      _linkedin_partner_id = '55443322';
      (function(c,l,a,r,i,t,y){c[a]=c[a]||function(){};t=l.createElement(r);t.src="https://www.clarity.ms/tag/"+i;})(window,document,"clarity","script","clar123abc");
      window._hjSettings={hjid:7654321,hjsv:6};
      pintrk('load', '2612345678901');
    </script>
    <script>(function(w,d,s,l,i){w[l]=w[l]||[];var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.src='https://www.googletagmanager.com/gtm.js?id='+i;})(window,document,'script','dataLayer','GTM-TEST123');</script>
  </head><body>
    <noscript><img src="https://www.facebook.com/tr?id=111222333444555&ev=PageView&noscript=1"></noscript>
    <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-TEST123"></iframe></noscript>
  </body></html>`;

  const { detectedPixels, findings } = auditPixels(makeContext(html));
  const platforms = new Set(detectedPixels.map((p) => p.platform));

  assert.deepEqual(
    [...platforms].sort(),
    ['clarity', 'ga4', 'google-ads', 'gtm', 'hotjar', 'linkedin', 'meta-pixel', 'pinterest', 'tiktok']
  );
  assert.equal(detectedPixels.some((p) => p.id === '999999999999999'), false);
  assert.ok(findings.some((f) => f.ruleId === 'pixels/detected-summary' && f.severity === 'pass'));
  assert.ok(findings.some((f) => f.ruleId === 'pixels/ga4-and-gtm-overlap' && f.severity === 'warn'));
  assert.equal(findings.some((f) => f.ruleId === 'pixels/duplicate-init'), false);
  assert.equal(findings.some((f) => f.ruleId === 'pixels/consent-mode-missing'), false);
});

test('auditPixels flags no-tracking-detected when page has no pixels', () => {
  const { detectedPixels, findings } = auditPixels(makeContext('<html><body><h1>Clean</h1></body></html>'));
  assert.equal(detectedPixels.length, 0);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].ruleId, 'pixels/no-tracking-detected');
  assert.equal(findings[0].severity, 'info');
});

test('auditPixels catches placeholder IDs, duplicate init, multiple GTM, missing PageView/noscript, and missing consent', () => {
  const html = `<html><head>
    <script>
      fbq('init', 'YOUR_PIXEL_ID');
      fbq('init', '123123123123123');
      fbq('init', '123123123123123');
      gtag('config', 'G-XXXXXXXXXX');
    </script>
    <script src="https://www.googletagmanager.com/gtm.js?id=GTM-AAAA111"></script>
    <script src="https://www.googletagmanager.com/gtm.js?id=GTM-BBBB222"></script>
  </head><body></body></html>`;

  const { findings } = auditPixels(makeContext(html));
  const ruleIds = new Set(findings.map((f) => f.ruleId));

  assert.ok(ruleIds.has('pixels/placeholder-id'));
  assert.ok(ruleIds.has('pixels/duplicate-init'));
  assert.ok(ruleIds.has('pixels/multiple-gtm-containers'));
  assert.ok(ruleIds.has('pixels/meta-missing-pageview'));
  assert.ok(ruleIds.has('pixels/meta-missing-noscript'));
  assert.ok(ruleIds.has('pixels/consent-mode-missing'));
});
