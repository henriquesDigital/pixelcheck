import type { Finding } from '../types.js';
import { isHttpUrl, truncateEvidence, type RuleContext } from './context.js';

function getPathnameExt(rawUrl: string): string {
  const clean = rawUrl.split('?')[0].split('#')[0].toLowerCase();
  const dot = clean.lastIndexOf('.');
  return dot === -1 ? '' : clean.slice(dot);
}

function resolveRemoteAssetUrl(src: string, pageUrl?: string): string | null {
  if (isHttpUrl(src)) return src;
  if (!pageUrl) return null;
  try {
    return new URL(src, pageUrl).href;
  } catch {
    return null;
  }
}

export async function auditPerformance(ctx: RuleContext): Promise<Finding[]> {
  const { page, doc, checkLocalAsset, probeRemoteUrl } = ctx;
  const findings: Finding[] = [];

  // HTML size check
  if (page.byteLength > 500 * 1024) {
    findings.push({
      ruleId: 'perf/html-too-large',
      category: 'performance',
      severity: 'error',
      title: 'HTML document exceeds 500 KB',
      message: `HTML payload is ${Math.round(page.byteLength / 1024)} KB, slowing Time to First Byte and parsing.`,
      fix: 'Move inline assets/SVG blobs to external cached files and trim unused markup.',
      file: page.file,
      evidence: `${Math.round(page.byteLength / 1024)} KB`,
    });
  } else if (page.byteLength > 200 * 1024) {
    findings.push({
      ruleId: 'perf/html-too-large',
      category: 'performance',
      severity: 'warn',
      title: 'HTML document exceeds 200 KB',
      message: `HTML payload is ${Math.round(page.byteLength / 1024)} KB.`,
      fix: 'Keep initial HTML lean (< 200 KB) by externalizing large inline scripts, styles, or SVGs.',
      file: page.file,
      evidence: `${Math.round(page.byteLength / 1024)} KB`,
    });
  }

  // Render-blocking scripts in <head>
  for (const script of doc.scripts) {
    if (
      script.inHead &&
      script.src &&
      !script.async &&
      !script.defer &&
      script.type?.toLowerCase() !== 'module'
    ) {
      findings.push({
        ruleId: 'perf/render-blocking-script',
        category: 'performance',
        severity: 'warn',
        title: 'Render-blocking script in <head>',
        message: `Script "${truncateEvidence(script.src)}" in <head> blocks HTML parsing.`,
        fix: 'Add defer or async (or move the script to the end of <body>).',
        file: page.file,
        line: script.line,
        evidence: truncateEvidence(script.src),
      });
    }
  }

  // Inline data: URI bloat (> 32 KB)
  for (const img of doc.images) {
    const src = (img.src ?? '').trim();
    if (src.toLowerCase().startsWith('data:') && Buffer.byteLength(src, 'utf8') > 32 * 1024) {
      findings.push({
        ruleId: 'perf/inline-base64-bloat',
        category: 'performance',
        severity: 'warn',
        title: 'Large inline base64 data URI',
        message: `Inline data URI image is ${Math.round(Buffer.byteLength(src, 'utf8') / 1024)} KB, inflating HTML and blocking caching.`,
        fix: 'Extract the base64 asset into an external compressed .webp or .avif file.',
        file: page.file,
        line: img.line,
      });
    }
  }

  const missingDims: Array<{ src: string; line: number }> = [];
  const missingLazy: Array<{ src: string; line: number }> = [];
  const sizeCache = new Map<string, number | undefined>();

  // Prefetch remote image sizes concurrently (up to 20 unique URLs)
  if (page.sourceType === 'remote') {
    const remoteUrlsToProbe: string[] = [];
    const seenRemoteUrls = new Set<string>();
    for (const img of doc.images) {
      const src = (img.src ?? '').trim();
      if (!src || src.toLowerCase().startsWith('data:')) continue;
      const targetUrl = resolveRemoteAssetUrl(src, page.url);
      if (targetUrl && !seenRemoteUrls.has(targetUrl)) {
        seenRemoteUrls.add(targetUrl);
        remoteUrlsToProbe.push(targetUrl);
        if (remoteUrlsToProbe.length >= 20) break;
      }
    }
    await Promise.all(
      remoteUrlsToProbe.map(async (targetUrl) => {
        const probe = await probeRemoteUrl(targetUrl);
        sizeCache.set(targetUrl, probe.ok ? probe.contentLength : undefined);
      })
    );
  }

  for (let idx = 0; idx < doc.images.length; idx++) {
    const img = doc.images[idx];
    const src = (img.src ?? '').trim();
    if (!src) continue;

    if (!img.width || !img.height) {
      missingDims.push({ src, line: img.line });
    }

    if (idx >= 2 && img.loading?.toLowerCase() !== 'lazy') {
      missingLazy.push({ src, line: img.line });
    }

    if (src.toLowerCase().startsWith('data:')) continue;

    const ext = getPathnameExt(src);
    let byteLength: number | undefined;
    if (sizeCache.has(src)) {
      byteLength = sizeCache.get(src);
    } else if (page.sourceType === 'local' && !isHttpUrl(src) && !src.startsWith('//')) {
      const info = await checkLocalAsset(src);
      byteLength = info.exists ? info.byteLength : undefined;
      sizeCache.set(src, byteLength);
    } else if (page.sourceType === 'remote') {
      const targetUrl = resolveRemoteAssetUrl(src, page.url);
      if (targetUrl && sizeCache.has(targetUrl)) {
        byteLength = sizeCache.get(targetUrl);
      }
    }

    if (ext === '.bmp' || ((ext === '.png' || ext === '.gif') && byteLength !== undefined && byteLength > 300 * 1024)) {
      findings.push({
        ruleId: 'perf/unoptimized-image-format',
        category: 'performance',
        severity: 'warn',
        title: `Unoptimized image format (${ext})`,
        message: `Image "${truncateEvidence(src)}" uses ${ext}${byteLength ? ` (${Math.round(byteLength / 1024)} KB)` : ''}.`,
        fix: 'Convert heavy PNG/GIF/BMP images to WebP or AVIF for faster mobile loading.',
        file: page.file,
        line: img.line,
        evidence: truncateEvidence(src),
      });
    }

    if (byteLength !== undefined) {
      if (byteLength > 1024 * 1024) {
        findings.push({
          ruleId: 'perf/image-too-large',
          category: 'performance',
          severity: 'error',
          title: 'Image exceeds 1 MB',
          message: `Image "${truncateEvidence(src)}" is ${(byteLength / (1024 * 1024)).toFixed(2)} MB.`,
          fix: 'Resize and compress the image (aim for < 200 KB in WebP/AVIF).',
          file: page.file,
          line: img.line,
          evidence: `${Math.round(byteLength / 1024)} KB`,
        });
      } else if (byteLength > 500 * 1024) {
        findings.push({
          ruleId: 'perf/image-too-large',
          category: 'performance',
          severity: 'warn',
          title: 'Image exceeds 500 KB',
          message: `Image "${truncateEvidence(src)}" is ${Math.round(byteLength / 1024)} KB.`,
          fix: 'Compress and resize the image for faster landing page LCP.',
          file: page.file,
          line: img.line,
          evidence: `${Math.round(byteLength / 1024)} KB`,
        });
      }
    }
  }

  if (missingDims.length > 3) {
    findings.push({
      ruleId: 'perf/image-missing-dimensions',
      category: 'performance',
      severity: 'warn',
      title: `${missingDims.length} images missing width/height`,
      message: `${missingDims.length} <img> elements lack explicit width or height attributes (lines ${missingDims.slice(0, 3).map((m) => m.line).join(', ')}...), risking Cumulative Layout Shift (CLS).`,
      fix: 'Add explicit width and height attributes to every <img> tag.',
      file: page.file,
      line: missingDims[0].line,
    });
  } else {
    for (const item of missingDims) {
      findings.push({
        ruleId: 'perf/image-missing-dimensions',
        category: 'performance',
        severity: 'warn',
        title: 'Image missing width/height',
        message: `Image "${truncateEvidence(item.src)}" is missing width or height attributes (CLS risk).`,
        fix: 'Add explicit width and height attributes.',
        file: page.file,
        line: item.line,
        evidence: truncateEvidence(item.src),
      });
    }
  }

  if (missingLazy.length > 3) {
    findings.push({
      ruleId: 'perf/image-missing-lazy',
      category: 'performance',
      severity: 'info',
      title: `${missingLazy.length} below-the-fold images missing loading="lazy"`,
      message: `${missingLazy.length} images (3rd image onward, starting at line ${missingLazy[0].line}) lack loading="lazy".`,
      fix: 'Add loading="lazy" to below-the-fold images.',
      file: page.file,
      line: missingLazy[0].line,
    });
  } else {
    for (const item of missingLazy) {
      findings.push({
        ruleId: 'perf/image-missing-lazy',
        category: 'performance',
        severity: 'info',
        title: 'Below-the-fold image missing loading="lazy"',
        message: `Image "${truncateEvidence(item.src)}" can defer offscreen loading with loading="lazy".`,
        fix: 'Add loading="lazy" to offscreen images.',
        file: page.file,
        line: item.line,
        evidence: truncateEvidence(item.src),
      });
    }
  }

  return findings;
}
