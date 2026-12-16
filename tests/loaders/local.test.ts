import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadLocalTarget, resolveLocalAsset } from '../../src/loaders/local.js';

test('loadLocalTarget discovers HTML files, ignores node_modules, sorts index.html first, and respects maxPages', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pixelcheck-local-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'node_modules', 'pkg'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'sub'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'node_modules', 'pkg', 'ignored.html'), '<html></html>');
    await fs.writeFile(path.join(tmpDir, 'about.html'), '<html><body>About</body></html>');
    await fs.writeFile(path.join(tmpDir, 'index.html'), '<html><body>Home</body></html>');
    await fs.writeFile(path.join(tmpDir, 'sub', 'offer.html'), '<html><body>Offer</body></html>');

    const pages = await loadLocalTarget(tmpDir, 2);
    assert.equal(pages.length, 2);
    assert.equal(pages[0].file, 'index.html');
    assert.equal(pages[1].file, 'about.html');

    const single = await loadLocalTarget(path.join(tmpDir, 'sub', 'offer.html'));
    assert.equal(single.length, 1);
    assert.equal(single[0].file, 'offer.html');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('resolveLocalAsset strips query/fragment, decodes URI safely, and blocks path traversal', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pixelcheck-asset-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'img'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'img', 'hero banner.png'), 'PNGDATA');

    const ok = await resolveLocalAsset(tmpDir, 'index.html', './img/hero%20banner.png?v=2#top');
    assert.equal(ok.exists, true);
    assert.equal(ok.byteLength, 7);

    const rootRel = await resolveLocalAsset(tmpDir, 'sub/page.html', '/img/hero%20banner.png');
    assert.equal(rootRel.exists, true);

    // Malformed %ZZ should not throw
    const malformed = await resolveLocalAsset(tmpDir, 'index.html', './%ZZ-broken.png');
    assert.equal(malformed.exists, false);

    // Path traversal outside baseDir MUST return exists: false
    const traversal = await resolveLocalAsset(tmpDir, 'index.html', '../../etc/passwd');
    assert.equal(traversal.exists, false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
