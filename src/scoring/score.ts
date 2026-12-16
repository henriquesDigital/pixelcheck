import type {
  AuditReport,
  CategoryId,
  CategoryScore,
  DetectedPixel,
  FailOnLevel,
  Finding,
  Grade,
  PageAuditResult,
  Severity,
} from '../types.js';
import { VERSION } from '../version.js';

export const CATEGORY_META: Record<CategoryId, { label: string; weight: number }> = {
  pixels: { label: 'Pixels & Tracking', weight: 25 },
  conversion: { label: 'Conversion & Links', weight: 20 },
  social: { label: 'Social & WhatsApp Previews', weight: 15 },
  performance: { label: 'Performance & Asset Weight', weight: 20 },
  'seo-security': { label: 'SEO & Security', weight: 20 },
};

const SEVERITY_PENALTY: Record<Severity, number> = {
  error: 25,
  warn: 8,
  info: 2,
  pass: 0,
};

export function scoreToGrade(score: number): Grade {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 55) return 'D';
  return 'F';
}

export function scorePage(params: {
  file: string;
  url?: string;
  detectedPixels: DetectedPixel[];
  findings: Finding[];
  activeCategories: CategoryId[];
}): PageAuditResult {
  const { file, url, detectedPixels, findings, activeCategories } = params;

  const categories: CategoryScore[] = activeCategories.map((cat) => {
    const meta = CATEGORY_META[cat];
    const catFindings = findings.filter((f) => f.category === cat);
    const counts: Record<Severity, number> = { error: 0, warn: 0, info: 0, pass: 0 };
    let penalty = 0;

    for (const f of catFindings) {
      counts[f.severity] += 1;
      penalty += SEVERITY_PENALTY[f.severity];
    }

    const score = Math.max(0, Math.min(100, 100 - penalty));
    return {
      category: cat,
      label: meta.label,
      weight: meta.weight,
      score,
      counts,
    };
  });

  const totalWeight = categories.reduce((acc, c) => acc + c.weight, 0);
  const overallScore =
    totalWeight > 0
      ? Math.round(categories.reduce((acc, c) => acc + c.score * c.weight, 0) / totalWeight)
      : 100;

  return {
    file,
    url,
    score: overallScore,
    grade: scoreToGrade(overallScore),
    detectedPixels,
    categories,
    findings,
  };
}

export function aggregateReport(params: {
  target: string;
  sourceType: 'local' | 'remote';
  durationMs: number;
  pages: PageAuditResult[];
}): AuditReport {
  const { target, sourceType, durationMs, pages } = params;
  const summary: Record<Severity, number> = { error: 0, warn: 0, info: 0, pass: 0 };

  for (const page of pages) {
    for (const f of page.findings) {
      summary[f.severity] += 1;
    }
  }

  const score =
    pages.length > 0
      ? Math.round(pages.reduce((acc, p) => acc + p.score, 0) / pages.length)
      : 100;

  return {
    tool: 'pixelcheck',
    version: VERSION,
    target,
    sourceType,
    timestamp: new Date().toISOString(),
    durationMs,
    score,
    grade: scoreToGrade(score),
    summary,
    pages,
  };
}

export function evaluatePolicy(
  report: AuditReport,
  failOn: FailOnLevel,
  minScore?: number
): boolean {
  if (minScore !== undefined && report.score < minScore) {
    return false;
  }
  if (failOn === 'error' && report.summary.error > 0) {
    return false;
  }
  if (failOn === 'warn' && (report.summary.error > 0 || report.summary.warn > 0)) {
    return false;
  }
  return true;
}
