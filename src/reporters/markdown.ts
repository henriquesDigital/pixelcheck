import type { AuditReport } from '../types.js';

function escMd(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function renderMarkdownReport(report: AuditReport): string {
  const lines: string[] = [];

  lines.push(`# pixelcheck Audit Report`);
  lines.push('');
  lines.push(
    `**Target:** \`${report.target}\` | **Score:** **${report.score}/100 (${report.grade})** | **Errors:** ${report.summary.error} | **Warnings:** ${report.summary.warn} | **Info:** ${report.summary.info}`
  );
  lines.push('');

  for (const page of report.pages) {
    if (report.pages.length > 1) {
      lines.push(`## Page: \`${page.file}\` (${page.score}/100 — ${page.grade})`);
      lines.push('');
    }

    lines.push('| Category | Score | Errors | Warnings | Info |');
    lines.push('| :--- | :---: | :---: | :---: | :---: |');
    for (const c of page.categories) {
      lines.push(
        `| ${escMd(c.label)} | ${c.score}/100 | ${c.counts.error} | ${c.counts.warn} | ${c.counts.info} |`
      );
    }
    lines.push('');

    if (page.detectedPixels.length > 0) {
      lines.push('### Detected Pixels');
      lines.push('');
      for (const p of page.detectedPixels) {
        lines.push(
          `- **${p.platform}**: \`${p.id}\`${p.isPlaceholder ? ' (placeholder)' : ''}${p.duplicateCount > 1 ? ` (${p.duplicateCount}x duplicate)` : ''}`
        );
      }
      lines.push('');
    }

    const actionable = page.findings.filter((f) => f.severity !== 'pass');
    if (actionable.length > 0) {
      lines.push('### Findings');
      lines.push('');
      lines.push('| Severity | Rule | Location | Message | Fix |');
      lines.push('| :--- | :--- | :--- | :--- | :--- |');
      for (const f of actionable) {
        const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '-';
        lines.push(
          `| ${f.severity.toUpperCase()} | \`${f.ruleId}\` | \`${escMd(loc)}\` | ${escMd(f.message)} | ${escMd(f.fix)} |`
        );
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}
