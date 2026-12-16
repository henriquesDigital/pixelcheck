import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { auditHtml, audit } from '../src/index.js';
import { isDirectExecution, parseArgs } from '../src/cli.js';

const CLEAN_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Clean High-Converting Landing Page</title>
  <meta name="description" content="A complete, fast landing page description with more than fifty characters for SEO.">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="canonical" href="https://example.com/">
  <link rel="icon" href="/favicon.ico">
  <meta property="og:title" content="Clean Landing">
  <meta property="og:description" content="Clean description">
  <meta property="og:image" content="https://example.com/og.jpg">
  <meta property="og:url" content="https://example.com/">
  <meta name="twitter:card" content="summary_large_image">
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('consent', 'default', { ad_storage: 'denied' });
    fbq('init', '111222333444555');
    fbq('track', 'PageView');
  </script>
</head>
<body>
  <h1>Launch Today</h1>
  <noscript><img src="https://www.facebook.com/tr?id=111222333444555&ev=PageView&noscript=1" alt=""></noscript>
</body>
</html>`;

test('auditHtml audits raw HTML and applies ignore/only filters', async () => {
  const report = await auditHtml(CLEAN_HTML, { file: 'clean.html' });
  assert.equal(report.score, 100);
  assert.equal(report.grade, 'A');
  assert.equal(report.summary.error, 0);

  const filtered = await auditHtml('<html><body></body></html>', { file: 'bad.html' }, {
    only: ['seo-security'],
    ignore: ['seo/missing-title', 'seo/missing-viewport'],
  });
  assert.equal(filtered.pages[0].categories.length, 1);
  assert.equal(filtered.pages[0].findings.some((f) => f.ruleId === 'seo/missing-title'), false);
});

test('parseArgs parses flags and rejects unknown options', () => {
  const parsed = parseArgs([
    'https://example.com',
    '--format', 'json',
    '--html', 'out.html',
    '--check-links',
    '--timeout', '3000',
    '--fail-on', 'warn',
    '--min-score', '85',
    '--ignore', 'seo/missing-lang,pixels/consent-mode-missing',
    '--only', 'pixels,social',
    '--max-pages', '5',
    '--no-color',
  ]);
  assert.equal(parsed.target, 'https://example.com');
  assert.equal(parsed.format, 'json');
  assert.equal(parsed.htmlPath, 'out.html');
  assert.equal(parsed.options.checkLinks, true);
  assert.equal(parsed.options.timeoutMs, 3000);
  assert.equal(parsed.failOn, 'warn');
  assert.equal(parsed.minScore, 85);
  assert.deepEqual(parsed.options.ignore, ['seo/missing-lang', 'pixels/consent-mode-missing']);
  assert.deepEqual(parsed.options.only, ['pixels', 'social']);
  assert.equal(parsed.options.maxPages, 5);
  assert.equal(parsed.color, false);

  assert.throws(() => parseArgs(['./site', '--unknown-flag']), /unknown/i);
});

test('CLI subprocess returns exit codes 0, 1, 2 and writes --html / --format json / sarif', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pixelcheck-cli-'));
  const cleanFile = path.join(tmpDir, 'clean.html');
  const badFile = path.join(tmpDir, 'bad.html');
  const htmlOut = path.join(tmpDir, 'report.html');
  await fs.writeFile(cleanFile, CLEAN_HTML, 'utf8');
  await fs.writeFile(path.join(tmpDir, 'favicon.ico'), 'ICO', 'utf8');
  await fs.writeFile(badFile, '<html><body><h1>Broken</h1></body></html>', 'utf8');

  const server = http.createServer((req, res) => {
    if (req.url === '/404') {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(CLEAN_HTML);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

  const cliPath = path.resolve('dist/src/cli.js');
  try {
    const cleanRun = spawnSync(process.execPath, [cliPath, cleanFile, '--format', 'json', '--html', htmlOut], {
      encoding: 'utf8',
    });
    assert.equal(cleanRun.status, 0);
    const parsedClean = JSON.parse(cleanRun.stdout);
    assert.equal(parsedClean.score, 100);
    const htmlExists = await fs.stat(htmlOut).then(() => true).catch(() => false);
    assert.equal(htmlExists, true);

    const failRun = spawnSync(process.execPath, [cliPath, badFile, '--format', 'sarif'], {
      encoding: 'utf8',
    });
    assert.equal(failRun.status, 1);
    const sarif = JSON.parse(failRun.stdout);
    assert.equal(sarif.version, '2.1.0');

    const minScoreFail = spawnSync(process.execPath, [cliPath, badFile, '--fail-on', 'none', '--min-score', '99'], {
      encoding: 'utf8',
    });
    assert.equal(minScoreFail.status, 1);

    const missingRun = spawnSync(process.execPath, [cliPath, path.join(tmpDir, 'nope.html')], {
      encoding: 'utf8',
    });
    assert.equal(missingRun.status, 2);

    const remote404Run = spawnSync(process.execPath, [cliPath, `${baseUrl}/404`], {
      encoding: 'utf8',
    });
    assert.equal(remote404Run.status, 2);

    const versionRun = spawnSync(process.execPath, [cliPath, '-v'], { encoding: 'utf8' });
    assert.equal(versionRun.status, 0);
    assert.match(versionRun.stdout, /1\.0\.0/);

    const remoteAudit = await audit(`${baseUrl}/`);
    assert.equal(remoteAudit.sourceType, 'remote');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('auditHtml with file="index.html" and no baseDir does not emit broken-local-asset', async () => {
  const report = await auditHtml(CLEAN_HTML, { file: 'index.html' });
  assert.equal(
    report.pages[0].findings.some((f) => f.ruleId === 'conversion/broken-local-asset'),
    false
  );
  assert.equal(report.score, 100);
});

test('CLI supports -o, --format md, -h, --no-color, --check-links, and symlinked bin execution', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pixelcheck-cli-extra-'));
  const mdOut = path.join(tmpDir, 'report.md');
  const htmlFile = path.join(tmpDir, 'page.html');
  const symlinkCli = path.join(tmpDir, 'pixelcheck-link.js');

  const server = http.createServer((req, res) => {
    if (req.url === '/dead') {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

  await fs.writeFile(
    htmlFile,
    `<html lang="en"><head><title>Link Check Test Page</title><meta name="description" content="Description over fifty characters long for testing CLI options."><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><h1>Hi</h1><a href="${baseUrl}/dead">Dead</a></body></html>`,
    'utf8'
  );

  const cliPath = path.resolve('dist/src/cli.js');
  let symlinkCreated = false;
  try {
    try {
      await fs.symlink(cliPath, symlinkCli);
      symlinkCreated = true;
    } catch {
      // Windows without Developer Mode may disallow file symlinks; skip symlink sub-check if EPERM
    }

    if (symlinkCreated) {
      const symRun = spawnSync(process.execPath, [symlinkCli, '-v'], { encoding: 'utf8' });
      assert.equal(symRun.status, 0);
      assert.match(symRun.stdout, /1\.0\.0/);
    }

    const helpRun = spawnSync(process.execPath, [cliPath, '-h'], { encoding: 'utf8' });
    assert.equal(helpRun.status, 0);
    assert.match(helpRun.stdout, /Usage:/);

    const mdRun = spawnSync(
      process.execPath,
      [cliPath, htmlFile, '--format', 'md', '-o', mdOut, '--check-links', '--no-color'],
      { encoding: 'utf8' }
    );
    assert.equal(mdRun.status, 1);
    const mdContent = await fs.readFile(mdOut, 'utf8');
    assert.match(mdContent, /conversion\/broken-remote-link/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('isDirectExecution returns false cleanly on missing or non-matching paths', () => {
  assert.equal(isDirectExecution(undefined, import.meta.url), false);
  assert.equal(isDirectExecution('/nonexistent/pixelcheck-bin', import.meta.url), false);
});
