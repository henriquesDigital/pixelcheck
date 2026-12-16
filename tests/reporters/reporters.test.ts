import test from 'node:test';
import assert from 'node:assert/strict';
import { formatReport } from '../../src/reporters/index.js';
import type { AuditReport } from '../../src/types.js';

function makeSampleReport(): AuditReport {
  return {
    tool: 'pixelcheck',
    version: '1.0.0',
    target: 'https://example.com/<script>alert(1)</script>',
    sourceType: 'remote',
    timestamp: '2026-12-15T12:00:00.000Z',
    durationMs: 42,
    score: 68,
    grade: 'D',
    summary: { error: 1, warn: 1, info: 1, pass: 1 },
    pages: [
      {
        file: 'index.html',
        url: 'https://example.com/',
        score: 68,
        grade: 'D',
        detectedPixels: [
          {
            platform: 'meta-pixel',
            id: '123456789012345',
            line: 5,
            isPlaceholder: false,
            duplicateCount: 1,
          },
        ],
        categories: [
          { category: 'pixels', label: 'Pixels & Tracking', weight: 25, score: 100, counts: { error: 0, warn: 0, info: 0, pass: 1 } },
          { category: 'seo-security', label: 'SEO & Security', weight: 20, score: 75, counts: { error: 1, warn: 0, info: 0, pass: 0 } },
        ],
        findings: [
          {
            ruleId: 'pixels/detected-summary',
            category: 'pixels',
            severity: 'pass',
            title: 'Detected 1 tracking pixel(s)',
            message: 'meta-pixel (123456789012345)',
            fix: 'No action needed.',
            file: 'index.html',
          },
          {
            ruleId: 'security/leaked-secret',
            category: 'seo-security',
            severity: 'error',
            title: 'Exposed Stripe Live Secret Key <script>alert(1)</script>',
            message: 'Potential Stripe Live Secret Key (sk_live_****WxYz) detected.',
            fix: 'Rotate key immediately.',
            file: 'index.html',
            line: 12,
            evidence: 'sk_live_****WxYz',
          },
          {
            ruleId: 'social/og-image-http',
            category: 'social',
            severity: 'warn',
            title: 'og:image uses insecure http://',
            message: 'Use https://',
            fix: 'Switch to https://',
            file: 'index.html',
            line: 8,
          },
          {
            ruleId: 'seo/missing-canonical',
            category: 'seo-security',
            severity: 'info',
            title: 'Missing canonical link tag',
            message: 'No canonical link.',
            fix: 'Add canonical.',
            file: 'index.html',
          },
        ],
      },
    ],
  };
}

test('formatReport renders terminal (no-color), json, markdown, sarif, and escaped self-contained html', () => {
  const report = makeSampleReport();

  const terminal = formatReport(report, 'terminal', { color: false });
  assert.equal(/\x1b\[/.test(terminal), false);
  assert.match(terminal, /pixelcheck/i);
  assert.match(terminal, /68\/100/);
  assert.match(terminal, /meta-pixel/);
  assert.match(terminal, /sk_live_\*\*\*\*WxYz/);

  const jsonStr = formatReport(report, 'json');
  const parsed = JSON.parse(jsonStr) as AuditReport;
  assert.equal(parsed.score, 68);
  assert.equal(parsed.pages[0].findings.length, 4);

  const md = formatReport(report, 'md');
  assert.match(md, /\| Category \| Score \|/);
  assert.match(md, /68\/100/);
  assert.match(md, /sk_live_\*\*\*\*WxYz/);

  const sarifStr = formatReport(report, 'sarif');
  const sarif = JSON.parse(sarifStr);
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].tool.driver.name, 'pixelcheck');
  // pass finding MUST be omitted from SARIF results
  assert.equal(sarif.runs[0].results.length, 3);
  assert.equal(sarif.runs[0].results[0].level, 'error');
  assert.equal(sarif.runs[0].results[1].level, 'warning');
  assert.equal(sarif.runs[0].results[2].level, 'note');

  const html = formatReport(report, 'html');
  assert.match(html, /<!doctype html>/i);
  // XSS payload MUST be escaped
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  // Zero external script/link assets
  assert.equal(/<link[^>]+href=["']https?:/i.test(html), false);
  assert.equal(/<script[^>]+src=["']https?:/i.test(html), false);
});
