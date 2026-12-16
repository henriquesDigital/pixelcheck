import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadRemoteTarget, createRemoteProber } from '../../src/loaders/remote.js';

function startTestServer() {
  let headCount = 0;
  let getCount = 0;
  let dedupHits = 0;

  const server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    if (url === '/redirect') {
      res.writeHead(302, { Location: '/final' });
      res.end();
      return;
    }
    if (url === '/final') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Robots-Tag': 'all',
      });
      res.end('<html><head><title>Final Page</title></head><body><h1>Ok</h1></body></html>');
      return;
    }
    if (url === '/not-found') {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('<h1>Not Found</h1>');
      return;
    }
    if (url === '/api.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
      return;
    }
    if (url === '/head-405') {
      if (req.method === 'HEAD') {
        headCount++;
        res.writeHead(405);
        res.end();
        return;
      }
      getCount++;
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': '2048' });
      res.end(Buffer.alloc(2048));
      return;
    }
    if (url === '/dedup') {
      dedupHits++;
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': '12' });
      res.end('hello world!');
      return;
    }
    if (url === '/slow') {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<html></html>');
        }
      }, 300);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html></html>');
  });

  return {
    server,
    getStats: () => ({ headCount, getCount, dedupHits }),
  };
}

test('loadRemoteTarget follows redirects, records headers, and rejects 404 or non-HTML', async () => {
  const { server } = startTestServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

  try {
    const page = await loadRemoteTarget(`${baseUrl}/redirect`, 3000);
    assert.equal(page.sourceType, 'remote');
    assert.equal(page.url, `${baseUrl}/final`);
    assert.equal(page.statusCode, 200);
    assert.equal(page.headers?.['x-robots-tag'], 'all');
    assert.ok(typeof page.responseTimeMs === 'number');

    await assert.rejects(() => loadRemoteTarget(`${baseUrl}/not-found`, 3000), /HTTP 404/);
    await assert.rejects(() => loadRemoteTarget(`${baseUrl}/api.json`, 3000), /HTML/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('createRemoteProber deduplicates URLs, falls back from HEAD 405 to GET, and handles timeouts', async () => {
  const { server, getStats } = startTestServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

  try {
    const probe = createRemoteProber(100);
    const fallbackRes = await probe(`${baseUrl}/head-405`);
    assert.equal(fallbackRes.ok, true);
    assert.equal(fallbackRes.status, 200);
    assert.equal(fallbackRes.contentLength, 2048);
    assert.equal(getStats().headCount, 1);
    assert.equal(getStats().getCount, 1);

    const [d1, d2, d3] = await Promise.all([
      probe(`${baseUrl}/dedup`),
      probe(`${baseUrl}/dedup`),
      probe(`${baseUrl}/dedup`),
    ]);
    assert.equal(d1.ok, true);
    assert.equal(d2.ok, true);
    assert.equal(d3.ok, true);
    assert.equal(getStats().dedupHits, 1);

    const slowRes = await probe(`${baseUrl}/slow`);
    assert.equal(slowRes.ok, false);
    assert.ok(slowRes.error);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('createRemoteProber falls back on 501 and enforces max concurrency of 6', async () => {
  let inFlight = 0;
  let maxInFlight = 0;

  const server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    if (url === '/head-501') {
      if (req.method === 'HEAD') {
        res.writeHead(501);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': '5' });
      res.end('hello');
      return;
    }
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    setTimeout(() => {
      inFlight--;
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': '2' });
      res.end('ok');
    }, 30);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

  try {
    const probe = createRemoteProber(3000);
    const res501 = await probe(`${baseUrl}/head-501`);
    assert.equal(res501.ok, true);
    assert.equal(res501.contentLength, 5);

    await Promise.all(
      Array.from({ length: 12 }, (_, i) => probe(`${baseUrl}/c/${i}`))
    );
    assert.ok(maxInFlight <= 6, `Expected maxInFlight <= 6, got ${maxInFlight}`);
    assert.ok(maxInFlight >= 2, `Expected concurrent execution, got ${maxInFlight}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
