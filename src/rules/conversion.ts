import type { Finding } from '../types.js';
import { isHttpUrl, truncateEvidence, type RuleContext } from './context.js';

function isSkippableLocalRef(ref: string): boolean {
  const t = ref.trim().toLowerCase();
  return (
    !t ||
    t.startsWith('http://') ||
    t.startsWith('https://') ||
    t.startsWith('//') ||
    t.startsWith('data:') ||
    t.startsWith('mailto:') ||
    t.startsWith('tel:') ||
    t.startsWith('javascript:') ||
    t.startsWith('#')
  );
}

function checkWhatsAppLink(href: string, line: number, file: string): Finding[] {
  const findings: Finding[] = [];
  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return findings;
  }

  const host = parsed.hostname.toLowerCase();
  const isWaMe = host === 'wa.me' || host === 'www.wa.me';
  const isApiWa = host === 'api.whatsapp.com' || host === 'web.whatsapp.com';
  if (!isWaMe && !isApiWa) return findings;

  const rawPhone = isWaMe
    ? parsed.pathname.replace(/^\/+/, '').split('/')[0] ?? ''
    : (parsed.searchParams.get('phone') ?? '');

  if (!rawPhone || /[^0-9]/.test(rawPhone) || rawPhone.length < 10 || rawPhone.length > 15) {
    findings.push({
      ruleId: 'conversion/whatsapp-invalid-phone',
      category: 'conversion',
      severity: 'error',
      title: 'Invalid WhatsApp phone number',
      message: `WhatsApp link has an invalid or missing phone number ("${rawPhone || 'empty'}").`,
      fix: 'Use digits only with country code (E.164 without "+"), e.g. https://wa.me/5511999998888.',
      file,
      line,
      evidence: truncateEvidence(href),
    });
  } else if (rawPhone.length === 10 || rawPhone.length === 11) {
    findings.push({
      ruleId: 'conversion/whatsapp-invalid-phone',
      category: 'conversion',
      severity: 'warn',
      title: 'WhatsApp number may be missing country code',
      message: `WhatsApp phone "${rawPhone}" has ${rawPhone.length} digits and appears to be missing the country code (e.g., 55 for Brazil).`,
      fix: `Prepend the country code to the number (e.g., https://wa.me/55${rawPhone}).`,
      file,
      line,
      evidence: truncateEvidence(href),
    });
  }

  // Check raw query string for unencoded spaces or raw newlines/# in text=
  const queryIdx = href.indexOf('?');
  if (queryIdx !== -1) {
    const rawQuery = href.slice(queryIdx + 1).split('#')[0];
    const textParam = rawQuery
      .split('&')
      .find((part) => part.toLowerCase().startsWith('text='));
    if (textParam) {
      const rawValue = textParam.slice(5);
      if (/[ \n\r]/.test(rawValue)) {
        findings.push({
          ruleId: 'conversion/whatsapp-unencoded-text',
          category: 'conversion',
          severity: 'warn',
          title: 'Unencoded WhatsApp message text',
          message: 'WhatsApp "text=" parameter contains unencoded spaces or line breaks.',
          fix: 'Encode the pre-filled message with encodeURIComponent() (spaces as %20).',
          file,
          line,
          evidence: truncateEvidence(href),
        });
      }
    }
  }

  return findings;
}

export async function auditConversion(ctx: RuleContext): Promise<Finding[]> {
  const { page, doc, options, checkLocalAsset, probeRemoteUrl } = ctx;
  const findings: Finding[] = [];
  const isHttpsPage = page.sourceType === 'remote' && (page.url?.startsWith('https://') ?? false);

  const canCheckLocalAssets = page.sourceType === 'local' && (page.baseDir !== undefined || page.target === 'index.html');
  let hasConversionTarget = doc.forms.length > 0;
  const checkedLocalRefs = new Set<string>();
  const remoteLinksToCheck: Array<{ href: string; line: number }> = [];
  const seenRemoteLinks = new Set<string>();

  for (const anchor of doc.anchors) {
    const href = (anchor.href ?? '').trim();
    const lower = href.toLowerCase();

    if (
      href === '' ||
      lower === 'javascript:void(0)' ||
      lower === 'javascript:void(0);' ||
      lower === 'javascript:;' ||
      (href === '#' && !anchor.hasClickHandler && !anchor.hasDataToggle)
    ) {
      findings.push({
        ruleId: 'conversion/dead-anchor',
        category: 'conversion',
        severity: 'warn',
        title: 'Dead or placeholder link',
        message: `Link "${anchor.text || href || '(empty)'}" uses "${href || '(empty)'}" with no click/modal handler.`,
        fix: 'Point the CTA link to a real destination URL, section #id, or attach an explicit click/modal handler.',
        file: page.file,
        line: anchor.line,
        evidence: truncateEvidence(href || anchor.text),
      });
      continue;
    }

    if (isHttpUrl(href)) {
      findings.push(...checkWhatsAppLink(href, anchor.line, page.file));
      if (/wa\.me|whatsapp\.com|hotmart|kiwify|stripe|eduzz|braip|mercadopago|checkout/i.test(href)) {
        hasConversionTarget = true;
      }
      if (options.checkLinks && !seenRemoteLinks.has(href)) {
        seenRemoteLinks.add(href);
        remoteLinksToCheck.push({ href, line: anchor.line });
      }
    } else if (canCheckLocalAssets && !isSkippableLocalRef(href)) {
      if (!checkedLocalRefs.has(href)) {
        checkedLocalRefs.add(href);
        const info = await checkLocalAsset(href);
        if (!info.exists) {
          findings.push({
            ruleId: 'conversion/broken-local-asset',
            category: 'conversion',
            severity: 'error',
            title: 'Broken local link target',
            message: `Local link "${href}" does not exist on disk.`,
            fix: 'Fix the relative path or create the missing target file before deploying.',
            file: page.file,
            line: anchor.line,
            evidence: truncateEvidence(href),
          });
        }
      }
    }
  }

  // Check local assets & mixed content for images, scripts, and links
  const resourceRefs: Array<{ kind: string; ref: string; line: number }> = [];
  for (const img of doc.images) {
    if (img.src) resourceRefs.push({ kind: 'image', ref: img.src.trim(), line: img.line });
  }
  for (const script of doc.scripts) {
    if (script.src) resourceRefs.push({ kind: 'script', ref: script.src.trim(), line: script.line });
  }
  for (const link of doc.links) {
    const rel = (link.rel ?? '').toLowerCase();
    if (link.href && (rel.includes('stylesheet') || rel.includes('icon') || rel.includes('preload'))) {
      resourceRefs.push({ kind: 'link', ref: link.href.trim(), line: link.line });
    }
  }

  for (const res of resourceRefs) {
    if (res.ref.toLowerCase().startsWith('http://')) {
      findings.push({
        ruleId: 'conversion/mixed-content',
        category: 'conversion',
        severity: isHttpsPage ? 'error' : 'warn',
        title: 'Insecure http:// resource reference',
        message: `${res.kind} loads over insecure HTTP ("${truncateEvidence(res.ref)}")${isHttpsPage ? ' on an HTTPS page' : ''}.`,
        fix: 'Switch the resource URL to https:// so browsers do not block it as mixed content.',
        file: page.file,
        line: res.line,
        evidence: truncateEvidence(res.ref),
      });
    } else if (canCheckLocalAssets && !isSkippableLocalRef(res.ref) && !checkedLocalRefs.has(res.ref)) {
      checkedLocalRefs.add(res.ref);
      const info = await checkLocalAsset(res.ref);
      if (!info.exists) {
        findings.push({
          ruleId: 'conversion/broken-local-asset',
          category: 'conversion',
          severity: 'error',
          title: `Missing local ${res.kind} asset`,
          message: `Referenced local ${res.kind} "${res.ref}" could not be found on disk.`,
          fix: 'Verify the file path and ensure the asset is included in your build output.',
          file: page.file,
          line: res.line,
          evidence: truncateEvidence(res.ref),
        });
      }
    }
  }

  // Active remote link checks (--check-links)
  if (options.checkLinks && remoteLinksToCheck.length > 0) {
    const results = await Promise.all(
      remoteLinksToCheck.map(async (item) => ({
        item,
        probe: await probeRemoteUrl(item.href),
      }))
    );
    for (const { item, probe } of results) {
      if (!probe.ok || (probe.status !== undefined && probe.status >= 400)) {
        findings.push({
          ruleId: 'conversion/broken-remote-link',
          category: 'conversion',
          severity: 'error',
          title: 'Broken outbound link',
          message: `Outbound link "${truncateEvidence(item.href)}" failed (${probe.status ? `HTTP ${probe.status}` : probe.error ?? 'unreachable'}).`,
          fix: 'Update or remove the broken destination URL.',
          file: page.file,
          line: item.line,
          evidence: truncateEvidence(item.href),
        });
      }
    }
  }

  // Forms without action or JS submit handler
  for (const form of doc.forms) {
    if (!form.action?.trim() && !form.hasSubmitHandler) {
      findings.push({
        ruleId: 'conversion/form-missing-action',
        category: 'conversion',
        severity: 'warn',
        title: 'Form missing action or submit handler',
        message: 'Form has no "action" attribute and no inline/framework submit handler detected.',
        fix: 'Add an explicit form action endpoint or an onsubmit/framework submit handler so leads are not lost.',
        file: page.file,
        line: form.line,
      });
    }
  }

  // UTM preservation hint
  if (hasConversionTarget) {
    const hasHiddenUtm = doc.forms.some((f) =>
      f.hiddenInputNames.some((n) => /^(utm_|fbclid|gclid|ttclid)/i.test(n))
    );
    const hasUtmScript = doc.scripts.some((s) =>
      /utm_source|URLSearchParams|fbclid|gclid/i.test(s.inline)
    );
    if (!hasHiddenUtm && !hasUtmScript) {
      findings.push({
        ruleId: 'conversion/utm-preservation-hint',
        category: 'conversion',
        severity: 'info',
        title: 'No UTM parameter forwarding detected',
        message: 'Page contains forms or WhatsApp/checkout CTAs without hidden UTM fields or a UTM propagation script.',
        fix: 'Capture and forward utm_source/utm_medium/utm_campaign (and fbclid/gclid) into hidden form inputs or outbound CTA links for attribution.',
        file: page.file,
      });
    }
  }

  return findings;
}
