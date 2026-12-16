import type { LoadedPage } from '../types.js';
import type { RemoteProbeInfo } from '../rules/context.js';

const USER_AGENT = 'pixelcheck/1.0';

function normalizeHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

export async function loadRemoteTarget(targetUrl: string, timeoutMs = 5000): Promise<LoadedPage> {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error(`Invalid URL: ${targetUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}": ${targetUrl}`);
  }

  const started = performance.now();
  let response: Response;
  try {
    response = await fetch(parsed.href, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch "${targetUrl}": ${message}`);
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Remote target returned HTTP ${response.status} (${response.statusText}): ${response.url}`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Expected HTML response from "${response.url}", received Content-Type: "${contentType || 'unknown'}"`);
  }

  const html = await response.text();
  const responseTimeMs = Math.round(performance.now() - started);
  const finalUrl = response.url || parsed.href;

  return {
    sourceType: 'remote',
    target: targetUrl,
    file: finalUrl,
    url: finalUrl,
    html,
    byteLength: Buffer.byteLength(html, 'utf8'),
    statusCode: response.status,
    responseTimeMs,
    headers: normalizeHeaders(response.headers),
  };
}

export function createRemoteProber(timeoutMs = 5000): (url: string) => Promise<RemoteProbeInfo> {
  const cache = new Map<string, Promise<RemoteProbeInfo>>();
  const maxConcurrency = 6;
  let active = 0;
  const queue: Array<() => void> = [];

  const withSlot = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= maxConcurrency) {
      await new Promise<void>((resolve) => queue.push(resolve));
    }
    active++;
    try {
      return await fn();
    } finally {
      active--;
      const next = queue.shift();
      if (next) next();
    }
  };

  const probeOnce = async (url: string): Promise<RemoteProbeInfo> => {
    return withSlot(async () => {
      try {
        let res = await fetch(url, {
          method: 'HEAD',
          redirect: 'follow',
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (res.status === 405 || res.status === 501) {
          await res.body?.cancel().catch(() => {});
          res = await fetch(url, {
            method: 'GET',
            redirect: 'follow',
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(timeoutMs),
          });
        }

        const rawLen = res.headers.get('content-length');
        const contentLength = rawLen !== null && /^\d+$/.test(rawLen.trim())
          ? Number.parseInt(rawLen.trim(), 10)
          : undefined;
        const contentType = res.headers.get('content-type') ?? undefined;
        await res.body?.cancel().catch(() => {});

        return {
          ok: res.ok,
          status: res.status,
          contentType,
          contentLength,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    });
  };

  return (url: string) => {
    const existing = cache.get(url);
    if (existing) return existing;
    const promise = probeOnce(url);
    cache.set(url, promise);
    return promise;
  };
}
