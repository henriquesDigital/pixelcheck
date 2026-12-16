import type { Finding } from '../types.js';
import { isHttpUrl, truncateEvidence, type RuleContext } from './context.js';

function getPathnameExt(rawUrl: string): string {
  try {
    const u = new URL(rawUrl, 'https://placeholder.local');
    const path = u.pathname.toLowerCase();
    const dot = path.lastIndexOf('.');
    return dot === -1 ? '' : path.slice(dot);
  } catch {
    const clean = rawUrl.split('?')[0].split('#')[0].toLowerCase();
    const dot = clean.lastIndexOf('.');
    return dot === -1 ? '' : clean.slice(dot);
  }
}

export async function auditSocial(ctx: RuleContext): Promise<Finding[]> {
  const { page, doc, options, checkLocalAsset, probeRemoteUrl } = ctx;
  const findings: Finding[] = [];

  const findMetaProp = (prop: string) =>
    doc.metas.find((m) => m.property?.toLowerCase() === prop || m.name?.toLowerCase() === prop);

  const ogTitle = findMetaProp('og:title');
  const ogDesc = findMetaProp('og:description');
  const ogImage = findMetaProp('og:image');
  const ogUrl = findMetaProp('og:url');
  const twitterCard = findMetaProp('twitter:card');

  if (!ogTitle?.content?.trim()) {
    findings.push({
      ruleId: 'social/missing-og-title',
      category: 'social',
      severity: 'warn',
      title: 'Missing og:title meta tag',
      message: 'WhatsApp, Facebook, and LinkedIn previews fall back to guessing the title without og:title.',
      fix: 'Add <meta property="og:title" content="Your Compelling Headline"> inside <head>.',
      file: page.file,
    });
  }

  if (!ogDesc?.content?.trim()) {
    findings.push({
      ruleId: 'social/missing-og-description',
      category: 'social',
      severity: 'warn',
      title: 'Missing og:description meta tag',
      message: 'Social share cards will lack a controlled summary snippet without og:description.',
      fix: 'Add <meta property="og:description" content="Concise value proposition"> inside <head>.',
      file: page.file,
    });
  }

  if (!ogUrl?.content?.trim()) {
    findings.push({
      ruleId: 'social/missing-og-url',
      category: 'social',
      severity: 'info',
      title: 'Missing og:url meta tag',
      message: 'og:url is not set; social crawlers use it to canonicalize share counts.',
      fix: 'Add <meta property="og:url" content="https://yourdomain.com/"> inside <head>.',
      file: page.file,
    });
  }

  if (!twitterCard?.content?.trim()) {
    findings.push({
      ruleId: 'social/missing-twitter-card',
      category: 'social',
      severity: 'info',
      title: 'Missing twitter:card meta tag',
      message: 'X/Twitter link previews default to plain links without twitter:card.',
      fix: 'Add <meta name="twitter:card" content="summary_large_image"> inside <head>.',
      file: page.file,
    });
  }

  const imgContent = ogImage?.content?.trim();
  if (!imgContent) {
    findings.push({
      ruleId: 'social/missing-og-image',
      category: 'social',
      severity: 'error',
      title: 'Missing og:image meta tag',
      message: 'Links shared on WhatsApp, Facebook, and LinkedIn will appear without a preview thumbnail.',
      fix: 'Add <meta property="og:image" content="https://yourdomain.com/og-cover.jpg"> (recommended 1200x630 PNG/JPG under 300 KB).',
      file: page.file,
    });
    return findings;
  }

  const line = ogImage?.line;
  const isAbsHttp = isHttpUrl(imgContent);
  if (!isAbsHttp) {
    findings.push({
      ruleId: 'social/og-image-relative',
      category: 'social',
      severity: 'error',
      title: 'og:image uses a relative path',
      message: `og:image "${truncateEvidence(imgContent)}" is relative. WhatsApp and Facebook require an absolute https:// URL.`,
      fix: 'Use a full absolute HTTPS URL for og:image (e.g., https://yourdomain.com/og-cover.jpg).',
      file: page.file,
      line,
      evidence: truncateEvidence(imgContent),
    });
  } else if (imgContent.toLowerCase().startsWith('http://')) {
    findings.push({
      ruleId: 'social/og-image-http',
      category: 'social',
      severity: 'warn',
      title: 'og:image uses insecure http://',
      message: `og:image "${truncateEvidence(imgContent)}" uses http:// instead of https://.`,
      fix: 'Serve og:image over https:// so messaging apps and social crawlers do not block the preview.',
      file: page.file,
      line,
      evidence: truncateEvidence(imgContent),
    });
  }

  const ext = getPathnameExt(imgContent);
  if (ext === '.svg' || ext === '.webp') {
    findings.push({
      ruleId: 'social/og-image-format',
      category: 'social',
      severity: 'warn',
      title: `Unsupported og:image format (${ext})`,
      message: `og:image uses ${ext}, which WhatsApp and several social crawlers fail to render.`,
      fix: 'Convert the social preview image to .jpg or .png (1200x630).',
      file: page.file,
      line,
      evidence: truncateEvidence(imgContent),
    });
  }

  let byteLength: number | undefined;
  if (!isAbsHttp && page.sourceType === 'local') {
    const info = await checkLocalAsset(imgContent);
    if (info.exists) byteLength = info.byteLength;
  } else if (isAbsHttp && (page.sourceType === 'remote' || options.checkLinks)) {
    const probe = await probeRemoteUrl(imgContent);
    if (probe.ok) byteLength = probe.contentLength;
  }

  if (byteLength !== undefined) {
    if (byteLength > 1024 * 1024) {
      findings.push({
        ruleId: 'social/og-image-too-large',
        category: 'social',
        severity: 'error',
        title: 'og:image exceeds 1 MB',
        message: `og:image is ${(byteLength / (1024 * 1024)).toFixed(2)} MB. Crawlers frequently time out or drop previews over 1 MB.`,
        fix: 'Compress og:image to under 300 KB (JPEG/PNG).',
        file: page.file,
        line,
        evidence: `${Math.round(byteLength / 1024)} KB`,
      });
    } else if (byteLength > 300 * 1024) {
      findings.push({
        ruleId: 'social/og-image-too-large',
        category: 'social',
        severity: 'warn',
        title: 'og:image exceeds 300 KB',
        message: `og:image is ${Math.round(byteLength / 1024)} KB (WhatsApp recommends under 300 KB for reliable previews).`,
        fix: 'Compress og:image to under 300 KB.',
        file: page.file,
        line,
        evidence: `${Math.round(byteLength / 1024)} KB`,
      });
    }
  }

  return findings;
}
