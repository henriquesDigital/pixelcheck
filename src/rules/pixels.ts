import type { DetectedPixel, Finding } from '../types.js';
import type { RuleContext } from './context.js';

type Platform = DetectedPixel['platform'];

interface PixelTracker {
  platform: Platform;
  id: string;
  line: number;
  initCount: number;
}

const PLACEHOLDER_REGEX =
  /^(X{4,}|0{6,}|123456|YOUR[_-]?|PIXEL[_-]?ID|REPLACE[_-]?|EXAMPLE|TEST[_-]?ID|UA-XXXXX)/i;
const PREFIXED_PLACEHOLDER_REGEX = /^(G|GTM|AW)-X{3,}/i;
const GA4_SAMPLE_REGEX = /^G-12345/i;

export function isPlaceholderPixelId(id: string): boolean {
  const trimmed = id.trim();
  return (
    PLACEHOLDER_REGEX.test(trimmed) ||
    PREFIXED_PLACEHOLDER_REGEX.test(trimmed) ||
    GA4_SAMPLE_REGEX.test(trimmed)
  );
}

export function auditPixels(ctx: RuleContext): { findings: Finding[]; detectedPixels: DetectedPixel[] } {
  const { page, doc } = ctx;
  const registry = new Map<string, PixelTracker>();
  const findings: Finding[] = [];

  const record = (platform: Platform, id: string, line: number, isInit: boolean) => {
    const cleanId = id.trim();
    if (!cleanId) return;
    const key = `${platform}:${cleanId}`;
    const existing = registry.get(key);
    if (existing) {
      if (isInit) existing.initCount += 1;
    } else {
      registry.set(key, {
        platform,
        id: cleanId,
        line,
        initCount: isInit ? 1 : 0,
      });
    }
  };

  let hasMetaPageView = false;
  let hasMetaScript = false;
  const metaNoscriptIds = new Set<string>();
  const ga4ConfigIds = new Set<string>();
  const ga4ScriptIds = new Set<string>();
  const gAdsConfigIds = new Set<string>();
  const gAdsScriptIds = new Set<string>();
  const gtmScriptIds = new Set<string>();

  let hasConsentMode = false;

  for (const script of doc.scripts) {
    const src = script.src ?? '';
    const inline = script.inline ?? '';
    const combined = `${src}\n${inline}`;

    if (/gtag\s*\(\s*['"]consent['"]\s*,\s*['"]default['"]/i.test(inline)) {
      hasConsentMode = true;
    }
    if (/Cookiebot|OneTrust|onetrust|cookieyes|tarteaucitron|cmp|consentmanager/i.test(combined)) {
      hasConsentMode = true;
    }

    // Meta Pixel
    if (/connect\.facebook\.net\/[^"'\s]*fbevents\.js/i.test(src)) {
      hasMetaScript = true;
    }
    for (const m of inline.matchAll(/fbq\s*\(\s*['"]init['"]\s*,\s*['"]([^'"]+)['"]/g)) {
      hasMetaScript = true;
      record('meta-pixel', m[1], script.line, true);
    }
    if (/fbq\s*\(\s*['"]track['"]\s*,\s*['"]PageView['"]/i.test(inline)) {
      hasMetaPageView = true;
    }

    // GA4 & Google Ads via <script src="...gtag/js?id=...">
    for (const m of src.matchAll(/googletagmanager\.com\/gtag\/js\?[^"'\s]*id=(G-[A-Za-z0-9_-]+)/gi)) {
      ga4ScriptIds.add(m[1]);
      // Count duplicate script tags for same G-ID only if already seen in script src
      const key = `ga4:${m[1]}`;
      const alreadyFromScript = registry.has(key) && ga4ScriptIds.has(m[1]) && !ga4ConfigIds.has(m[1]);
      record('ga4', m[1], script.line, alreadyFromScript || !registry.has(key));
    }
    for (const m of src.matchAll(/googletagmanager\.com\/gtag\/js\?[^"'\s]*id=(AW-[A-Za-z0-9_-]+)/gi)) {
      const key = `google-ads:${m[1]}`;
      const already = gAdsScriptIds.has(m[1]);
      gAdsScriptIds.add(m[1]);
      record('google-ads', m[1], script.line, already || !registry.has(key));
    }

    // GA4 & Google Ads via inline gtag('config', '...')
    for (const m of inline.matchAll(/gtag\s*\(\s*['"]config['"]\s*,\s*['"](G-[A-Za-z0-9_-]+)['"]/g)) {
      const id = m[1];
      const isSecondConfig = ga4ConfigIds.has(id);
      ga4ConfigIds.add(id);
      const key = `ga4:${id}`;
      // First config pairs cleanly with gtag/js script tag; subsequent configs are duplicates
      if (!registry.has(key)) {
        record('ga4', id, script.line, true);
      } else if (isSecondConfig) {
        record('ga4', id, script.line, true);
      }
    }
    for (const m of inline.matchAll(/gtag\s*\(\s*['"]config['"]\s*,\s*['"](AW-[A-Za-z0-9_-]+)['"]/g)) {
      const id = m[1];
      const isSecondConfig = gAdsConfigIds.has(id);
      gAdsConfigIds.add(id);
      const key = `google-ads:${id}`;
      if (!registry.has(key) || isSecondConfig) {
        record('google-ads', id, script.line, true);
      }
    }

    // GTM
    for (const m of src.matchAll(/googletagmanager\.com\/gtm\.js\?[^"'\s]*id=(GTM-[A-Za-z0-9_-]+)/gi)) {
      gtmScriptIds.add(m[1]);
      record('gtm', m[1], script.line, true);
    }
    if (/gtm\.start|googletagmanager\.com\/gtm\.js/i.test(inline)) {
      for (const m of inline.matchAll(/['"](GTM-[A-Za-z0-9_-]+)['"]/g)) {
        gtmScriptIds.add(m[1]);
        record('gtm', m[1], script.line, true);
      }
    }

    // TikTok
    for (const m of inline.matchAll(/ttq\.load\s*\(\s*['"]([^'"]+)['"]/g)) {
      record('tiktok', m[1], script.line, true);
    }

    // LinkedIn
    for (const m of inline.matchAll(/_linkedin_partner_id\s*=\s*['"]?([A-Za-z0-9_-]+)['"]?/g)) {
      record('linkedin', m[1], script.line, true);
    }
    for (const m of src.matchAll(/px\.ads\.linkedin\.com\/collect\/\?pid=([0-9]+)/gi)) {
      record('linkedin', m[1], script.line, true);
    }

    // Microsoft Clarity
    for (const m of src.matchAll(/clarity\.ms\/tag\/([A-Za-z0-9_-]+)/gi)) {
      record('clarity', m[1], script.line, true);
    }
    if (/clarity\.ms\/tag/i.test(inline)) {
      for (const m of inline.matchAll(/clarity\s*["']\s*,\s*["']script["']\s*,\s*["']([A-Za-z0-9_-]+)["']/g)) {
        record('clarity', m[1], script.line, true);
      }
    }

    // Hotjar
    for (const m of inline.matchAll(/hjid\s*:\s*([0-9]+)/g)) {
      record('hotjar', m[1], script.line, true);
    }

    // Pinterest
    for (const m of inline.matchAll(/pintrk\s*\(\s*['"]load['"]\s*,\s*['"]([^'"]+)['"]/g)) {
      record('pinterest', m[1], script.line, true);
    }
  }

  for (const ns of doc.noscripts) {
    for (const m of ns.content.matchAll(/facebook\.com\/tr\?[^"'\s]*id=([^&"'\s]+)/gi)) {
      metaNoscriptIds.add(m[1]);
      if (!registry.has(`meta-pixel:${m[1]}`)) {
        record('meta-pixel', m[1], ns.line, false);
      }
    }
    for (const m of ns.content.matchAll(/googletagmanager\.com\/ns\.html\?[^"'\s]*id=(GTM-[A-Za-z0-9_-]+)/gi)) {
      if (!gtmScriptIds.has(m[1])) {
        record('gtm', m[1], ns.line, false);
      }
    }
  }

  const detectedPixels: DetectedPixel[] = [];
  for (const tracker of registry.values()) {
    const isPlaceholder = isPlaceholderPixelId(tracker.id);
    const duplicateCount = Math.max(tracker.initCount, 1);
    detectedPixels.push({
      platform: tracker.platform,
      id: tracker.id,
      line: tracker.line,
      isPlaceholder,
      duplicateCount,
    });
  }

  if (detectedPixels.length === 0) {
    findings.push({
      ruleId: 'pixels/no-tracking-detected',
      category: 'pixels',
      severity: 'info',
      title: 'No tracking pixels detected',
      message: 'No ad tracking pixels or analytics tags (Meta Pixel, GA4, GTM, TikTok, etc.) were found in static HTML.',
      fix: 'If this landing page runs paid campaigns, install your tracking pixel or Google Tag Manager container before publishing.',
      file: page.file,
    });
    return { findings, detectedPixels };
  }

  // Summary pass finding
  const validPixels = detectedPixels.filter((p) => !p.isPlaceholder);
  if (validPixels.length > 0) {
    findings.push({
      ruleId: 'pixels/detected-summary',
      category: 'pixels',
      severity: 'pass',
      title: `Detected ${validPixels.length} tracking pixel(s)`,
      message: validPixels.map((p) => `${p.platform} (${p.id})`).join(', '),
      fix: 'No action needed.',
      file: page.file,
    });
  }

  for (const pixel of detectedPixels) {
    if (pixel.isPlaceholder) {
      findings.push({
        ruleId: 'pixels/placeholder-id',
        category: 'pixels',
        severity: 'error',
        title: `Placeholder tracking ID detected (${pixel.platform})`,
        message: `Tracking tag for ${pixel.platform} still uses placeholder ID "${pixel.id}".`,
        fix: `Replace "${pixel.id}" with your real production ${pixel.platform} ID before running ads.`,
        file: page.file,
        line: pixel.line,
        evidence: pixel.id,
      });
    }

    if (pixel.duplicateCount > 1) {
      findings.push({
        ruleId: 'pixels/duplicate-init',
        category: 'pixels',
        severity: 'error',
        title: `Duplicate initialization for ${pixel.platform}`,
        message: `${pixel.platform} ID "${pixel.id}" is initialized ${pixel.duplicateCount} times on the same page, which causes duplicate conversion events.`,
        fix: `Keep only a single initialization call for "${pixel.id}".`,
        file: page.file,
        line: pixel.line,
        evidence: `${pixel.id} (${pixel.duplicateCount}x)`,
      });
    }
  }

  const gtmPixels = detectedPixels.filter((p) => p.platform === 'gtm');
  if (gtmPixels.length > 1) {
    findings.push({
      ruleId: 'pixels/multiple-gtm-containers',
      category: 'pixels',
      severity: 'warn',
      title: 'Multiple GTM containers loaded',
      message: `Found ${gtmPixels.length} Google Tag Manager containers (${gtmPixels.map((g) => g.id).join(', ')}).`,
      fix: 'Consolidate tags into a single GTM container unless separate governance is strictly required.',
      file: page.file,
      line: gtmPixels[1].line,
      evidence: gtmPixels.map((g) => g.id).join(', '),
    });
  }

  const metaPixels = detectedPixels.filter((p) => p.platform === 'meta-pixel');
  if (hasMetaScript && metaPixels.length > 0 && !hasMetaPageView) {
    findings.push({
      ruleId: 'pixels/meta-missing-pageview',
      category: 'pixels',
      severity: 'warn',
      title: 'Meta Pixel missing PageView event',
      message: `Meta Pixel (${metaPixels[0].id}) is initialized without fbq('track', 'PageView').`,
      fix: "Add fbq('track', 'PageView'); immediately after fbq('init', ...) so page visits are recorded.",
      file: page.file,
      line: metaPixels[0].line,
    });
  }

  if (hasMetaScript && metaPixels.length > 0) {
    const missingNoscript = metaPixels.filter((p) => !metaNoscriptIds.has(p.id));
    if (missingNoscript.length > 0) {
      findings.push({
        ruleId: 'pixels/meta-missing-noscript',
        category: 'pixels',
        severity: 'warn',
        title: 'Meta Pixel missing <noscript> fallback',
        message: `Meta Pixel (${missingNoscript[0].id}) has no matching <noscript> tracking image fallback.`,
        fix: `Add <noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${missingNoscript[0].id}&ev=PageView&noscript=1" /></noscript> inside <body>.`,
        file: page.file,
        line: missingNoscript[0].line,
      });
    }
  }

  const ga4Pixels = detectedPixels.filter((p) => p.platform === 'ga4');
  if (ga4Pixels.length > 0 && gtmPixels.length > 0) {
    findings.push({
      ruleId: 'pixels/ga4-and-gtm-overlap',
      category: 'pixels',
      severity: 'warn',
      title: 'Direct GA4 tag alongside GTM',
      message: `GA4 (${ga4Pixels[0].id}) is hardcoded in HTML alongside GTM (${gtmPixels[0].id}). If GTM also fires GA4, pageviews will be double-counted.`,
      fix: 'Manage GA4 exclusively inside Google Tag Manager or remove the duplicate direct gtag.js snippet.',
      file: page.file,
      line: ga4Pixels[0].line,
    });
  }

  if (!hasConsentMode) {
    findings.push({
      ruleId: 'pixels/consent-mode-missing',
      category: 'pixels',
      severity: 'info',
      title: 'No Consent Mode or CMP detected',
      message: 'Tracking tags are present without a recognized gtag consent default or Consent Management Platform hook.',
      fix: 'If targeting EU/LGPD-regulated traffic, configure Google Consent Mode v2 or a CMP banner before firing ad tags.',
      file: page.file,
    });
  }

  return { findings, detectedPixels };
}
