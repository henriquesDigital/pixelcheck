import { loadLocalTarget, resolveLocalAsset } from './loaders/local.js';
import { createRemoteProber, loadRemoteTarget } from './loaders/remote.js';
import { parseHtml } from './parser/html.js';
import { formatReport } from './reporters/index.js';
import { auditConversion } from './rules/conversion.js';
import type { RuleContext } from './rules/context.js';
import { auditPerformance } from './rules/performance.js';
import { auditPixels } from './rules/pixels.js';
import { auditSeoSecurity } from './rules/seo-security.js';
import { auditSocial } from './rules/social.js';
import { aggregateReport, scorePage } from './scoring/score.js';
import type {
  AuditOptions,
  AuditReport,
  CategoryId,
  DetectedPixel,
  Finding,
  LoadedPage,
  PageAuditResult,
} from './types.js';
import { VERSION } from './version.js';

export * from './types.js';
export { formatReport, VERSION };

const ALL_CATEGORIES: CategoryId[] = [
  'pixels',
  'conversion',
  'social',
  'performance',
  'seo-security',
];

async function auditLoadedPage(
  page: LoadedPage,
  options: AuditOptions,
  probeRemoteUrl: RuleContext['probeRemoteUrl']
): Promise<PageAuditResult> {
  const doc = parseHtml(page.html);
  const activeCategories =
    options.only && options.only.length > 0 ? options.only : ALL_CATEGORIES;
  const activeSet = new Set(activeCategories);
  const ignoreSet = new Set(options.ignore ?? []);

  const ctx: RuleContext = {
    page,
    doc,
    options,
    checkLocalAsset: async (ref: string) => {
      if (page.sourceType !== 'local' || !page.baseDir) {
        return { exists: false };
      }
      return resolveLocalAsset(page.baseDir, page.file, ref);
    },
    probeRemoteUrl,
  };

  let detectedPixels: DetectedPixel[] = [];
  const rawFindings: Finding[] = [];

  if (activeSet.has('pixels')) {
    const pxRes = auditPixels(ctx);
    detectedPixels = pxRes.detectedPixels;
    rawFindings.push(...pxRes.findings);
  }
  if (activeSet.has('conversion')) {
    rawFindings.push(...(await auditConversion(ctx)));
  }
  if (activeSet.has('social')) {
    rawFindings.push(...(await auditSocial(ctx)));
  }
  if (activeSet.has('performance')) {
    rawFindings.push(...(await auditPerformance(ctx)));
  }
  if (activeSet.has('seo-security')) {
    rawFindings.push(...(await auditSeoSecurity(ctx)));
  }

  const filtered = rawFindings.filter((f) => !ignoreSet.has(f.ruleId));

  return scorePage({
    file: page.file,
    url: page.url,
    detectedPixels,
    findings: filtered,
    activeCategories,
  });
}

export async function auditHtml(
  html: string,
  context?: Partial<LoadedPage>,
  options: AuditOptions = {}
): Promise<AuditReport> {
  const started = performance.now();
  const page: LoadedPage = {
    sourceType: context?.sourceType ?? 'local',
    target: context?.target ?? context?.file ?? 'inline.html',
    file: context?.file ?? 'inline.html',
    baseDir: context?.baseDir,
    url: context?.url,
    html,
    byteLength: context?.byteLength ?? Buffer.byteLength(html, 'utf8'),
    statusCode: context?.statusCode,
    responseTimeMs: context?.responseTimeMs,
    headers: context?.headers,
  };

  const probeRemoteUrl = createRemoteProber(options.timeoutMs ?? 5000);
  const pageResult = await auditLoadedPage(page, options, probeRemoteUrl);
  const durationMs = Math.round(performance.now() - started);

  return aggregateReport({
    target: page.target,
    sourceType: page.sourceType,
    durationMs,
    pages: [pageResult],
  });
}

export async function audit(target: string, options: AuditOptions = {}): Promise<AuditReport> {
  const started = performance.now();
  const isRemote = /^https?:\/\//i.test(target.trim());
  const timeoutMs = options.timeoutMs ?? 5000;
  const probeRemoteUrl = createRemoteProber(timeoutMs);

  const pages = isRemote
    ? [await loadRemoteTarget(target.trim(), timeoutMs)]
    : await loadLocalTarget(target, options.maxPages ?? 20);

  const pageResults: PageAuditResult[] = [];
  for (const page of pages) {
    pageResults.push(await auditLoadedPage(page, options, probeRemoteUrl));
  }

  const durationMs = Math.round(performance.now() - started);
  return aggregateReport({
    target,
    sourceType: isRemote ? 'remote' : 'local',
    durationMs,
    pages: pageResults,
  });
}
