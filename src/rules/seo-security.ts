import type { Finding } from '../types.js';
import type { RuleContext } from './context.js';

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Meta Access Token', regex: /\bEAA[A-Za-z0-9]{37,}\b/g },
  { label: 'Stripe Live Secret Key', regex: /\bsk_live_[A-Za-z0-9]{16,}\b/g },
  { label: 'OpenAI API Key', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{28,}\b/g },
  { label: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: 'GitHub Personal Access Token', regex: /\bghp_[A-Za-z0-9]{36}\b/g },
];

export function redactSecret(secret: string): string {
  const knownPrefixes = ['sk_live_', 'sk-proj-', 'ghp_', 'AKIA', 'EAA', 'sk-'];
  let prefix = knownPrefixes.find((p) => secret.startsWith(p));
  if (!prefix) {
    prefix = secret.slice(0, Math.min(4, secret.length));
  }
  const suffix = secret.length > prefix.length + 4 ? secret.slice(-4) : '****';
  return `${prefix}****${suffix}`;
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

export async function auditSeoSecurity(ctx: RuleContext): Promise<Finding[]> {
  const { page, doc } = ctx;
  const findings: Finding[] = [];

  // 1. Title
  if (!doc.title || doc.title.trim().length === 0) {
    findings.push({
      ruleId: 'seo/missing-title',
      category: 'seo-security',
      severity: 'error',
      title: 'Missing <title> tag',
      message: 'Page has no <title> element or it is empty.',
      fix: 'Add a descriptive <title> (15–65 characters) inside <head>.',
      file: page.file,
    });
  } else if (doc.title.length < 15 || doc.title.length > 65) {
    findings.push({
      ruleId: 'seo/title-length',
      category: 'seo-security',
      severity: 'warn',
      title: 'Suboptimal <title> length',
      message: `<title> is ${doc.title.length} characters (recommended 15–65 characters).`,
      fix: 'Keep <title> concise and compelling between 15 and 65 characters.',
      file: page.file,
      line: doc.titleLine,
      evidence: `${doc.title.length} chars`,
    });
  }

  // 2. Meta description
  const descMeta = doc.metas.find((m) => m.name?.toLowerCase() === 'description');
  const desc = descMeta?.content?.trim();
  if (!desc) {
    findings.push({
      ruleId: 'seo/missing-description',
      category: 'seo-security',
      severity: 'warn',
      title: 'Missing meta description',
      message: 'No <meta name="description"> found.',
      fix: 'Add <meta name="description" content="..."> (50–165 characters) to improve search snippets.',
      file: page.file,
    });
  } else if (desc.length < 50 || desc.length > 165) {
    findings.push({
      ruleId: 'seo/description-length',
      category: 'seo-security',
      severity: 'info',
      title: 'Suboptimal meta description length',
      message: `Meta description is ${desc.length} characters (recommended 50–165 characters).`,
      fix: 'Adjust meta description to 50–165 characters so it is neither too sparse nor truncated.',
      file: page.file,
      line: descMeta?.line,
      evidence: `${desc.length} chars`,
    });
  }

  // 3. Accidental noindex (meta robots/googlebot or X-Robots-Tag header)
  const robotsMeta = doc.metas.find((m) => {
    const n = m.name?.toLowerCase();
    return (n === 'robots' || n === 'googlebot') && /\bnoindex\b/i.test(m.content ?? '');
  });
  const xRobotsHeader = page.headers?.['x-robots-tag'];
  const headerNoindex = typeof xRobotsHeader === 'string' && /\bnoindex\b/i.test(xRobotsHeader);

  if (robotsMeta || headerNoindex) {
    findings.push({
      ruleId: 'seo/accidental-noindex',
      category: 'seo-security',
      severity: 'error',
      title: 'Page blocked from search indexing (noindex)',
      message: robotsMeta
        ? `<meta name="${robotsMeta.name}" content="${robotsMeta.content}"> prevents Google from indexing this page.`
        : `HTTP header X-Robots-Tag: ${xRobotsHeader} prevents Google from indexing this page.`,
      fix: 'Remove "noindex" unless this landing page is intentionally hidden from search engines.',
      file: page.file,
      line: robotsMeta?.line,
      evidence: robotsMeta?.content ?? xRobotsHeader,
    });
  }

  // 4. H1 checks
  const h1s = doc.headings.filter((h) => h.level === 1);
  if (h1s.length === 0) {
    findings.push({
      ruleId: 'seo/missing-h1',
      category: 'seo-security',
      severity: 'warn',
      title: 'Missing <h1> heading',
      message: 'Page has no <h1> element.',
      fix: 'Add one clear <h1> main headline at the top of the landing page.',
      file: page.file,
    });
  } else if (h1s.length > 1) {
    findings.push({
      ruleId: 'seo/multiple-h1',
      category: 'seo-security',
      severity: 'info',
      title: `Multiple <h1> headings (${h1s.length})`,
      message: `Found ${h1s.length} <h1> elements on the page.`,
      fix: 'Prefer a single <h1> for the primary hero headline and use <h2>–<h6> for sub-sections.',
      file: page.file,
      line: h1s[1].line,
    });
  }

  // 5. Viewport
  const viewport = doc.metas.find((m) => m.name?.toLowerCase() === 'viewport');
  if (!viewport?.content?.trim()) {
    findings.push({
      ruleId: 'seo/missing-viewport',
      category: 'seo-security',
      severity: 'error',
      title: 'Missing viewport meta tag',
      message: 'No <meta name="viewport"> found. Mobile ad traffic will render a zoomed-out desktop layout.',
      fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1.0"> inside <head>.',
      file: page.file,
    });
  }

  // 6. <html lang>
  if (!doc.htmlLang?.trim()) {
    findings.push({
      ruleId: 'seo/missing-lang',
      category: 'seo-security',
      severity: 'warn',
      title: 'Missing lang attribute on <html>',
      message: '<html> element does not specify a lang attribute (e.g., lang="en" or lang="pt-BR").',
      fix: 'Add a valid BCP-47 lang attribute to <html> for accessibility and search engines.',
      file: page.file,
    });
  }

  // 7. Canonical
  const hasCanonical = doc.links.some(
    (l) => l.rel?.toLowerCase().split(/\s+/).includes('canonical') && Boolean(l.href?.trim())
  );
  if (!hasCanonical) {
    findings.push({
      ruleId: 'seo/missing-canonical',
      category: 'seo-security',
      severity: 'info',
      title: 'Missing canonical link tag',
      message: 'No <link rel="canonical"> found; ad UTM query strings may create duplicate URL variants.',
      fix: 'Add <link rel="canonical" href="https://yourdomain.com/"> inside <head>.',
      file: page.file,
    });
  }

  // 8. Favicon
  const hasFavicon = doc.links.some(
    (l) => l.rel?.toLowerCase().split(/\s+/).includes('icon') && Boolean(l.href?.trim())
  );
  if (!hasFavicon) {
    findings.push({
      ruleId: 'seo/missing-favicon',
      category: 'seo-security',
      severity: 'info',
      title: 'Missing favicon',
      message: 'No <link rel="icon"> found.',
      fix: 'Add <link rel="icon" href="/favicon.ico"> inside <head> for browser tabs and bookmarks.',
      file: page.file,
    });
  }

  // 9. Image alt attributes (excluding decorative alt="")
  const missingAlt = doc.images.filter((img) => img.alt === undefined);
  if (missingAlt.length > 3) {
    findings.push({
      ruleId: 'seo/image-missing-alt',
      category: 'seo-security',
      severity: 'warn',
      title: `${missingAlt.length} images missing alt attribute`,
      message: `${missingAlt.length} <img> elements lack an alt attribute (starting at line ${missingAlt[0].line}).`,
      fix: 'Add descriptive alt="..." text (or alt="" for purely decorative images).',
      file: page.file,
      line: missingAlt[0].line,
    });
  } else {
    for (const img of missingAlt) {
      findings.push({
        ruleId: 'seo/image-missing-alt',
        category: 'seo-security',
        severity: 'warn',
        title: 'Image missing alt attribute',
        message: `Image "${img.src ?? '(no src)'}" has no alt attribute.`,
        fix: 'Add descriptive alt="..." text (or alt="" if purely decorative).',
        file: page.file,
        line: img.line,
      });
    }
  }

  // 10. Leaked secrets (ALWAYS redacted!)
  const seenRedacted = new Set<string>();
  for (const { label, regex } of SECRET_PATTERNS) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(page.html)) !== null) {
      const raw = match[0];
      const redacted = redactSecret(raw);
      const key = `${label}:${redacted}`;
      if (seenRedacted.has(key)) continue;
      seenRedacted.add(key);

      findings.push({
        ruleId: 'security/leaked-secret',
        category: 'seo-security',
        severity: 'error',
        title: `Exposed ${label} in HTML`,
        message: `Potential ${label} (${redacted}) detected in client-side HTML/inline script.`,
        fix: 'Revoke and rotate this credential immediately, and move API calls to a server-side endpoint.',
        file: page.file,
        line: lineNumberAt(page.html, match.index),
        evidence: redacted,
      });
    }
  }

  // 11. Remote-only security checks
  if (page.sourceType === 'remote' && page.url) {
    if (page.url.toLowerCase().startsWith('http://')) {
      findings.push({
        ruleId: 'security/no-https',
        category: 'seo-security',
        severity: 'error',
        title: 'Page served over insecure HTTP',
        message: `Final URL "${page.url}" is not using HTTPS.`,
        fix: 'Enable TLS/SSL and redirect all http:// traffic to https://.',
        file: page.file,
        evidence: page.url,
      });
    }

    const headers = page.headers ?? {};
    const missingHeaders: string[] = [];
    if (!headers['strict-transport-security']) missingHeaders.push('Strict-Transport-Security');
    if (!headers['x-content-type-options']) missingHeaders.push('X-Content-Type-Options');
    if (!headers['referrer-policy']) missingHeaders.push('Referrer-Policy');
    const csp = headers['content-security-policy'] ?? '';
    if (!headers['x-frame-options'] && !/frame-ancestors/i.test(csp)) {
      missingHeaders.push('X-Frame-Options / CSP frame-ancestors');
    }

    if (missingHeaders.length > 0) {
      findings.push({
        ruleId: 'security/missing-headers',
        category: 'seo-security',
        severity: 'info',
        title: 'Missing recommended security headers',
        message: `Response is missing: ${missingHeaders.join(', ')}.`,
        fix: 'Configure your web server or CDN (Cloudflare/Netlify/Vercel) to send standard HTTP security headers.',
        file: page.file,
        evidence: missingHeaders.join(', '),
      });
    }
  }

  return findings;
}
