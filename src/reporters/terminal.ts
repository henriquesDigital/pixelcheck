import type { AuditReport, FormatOptions, Severity } from '../types.js';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
};

function paint(enabled: boolean, code: string, text: string): string {
  return enabled ? `${code}${text}${ANSI.reset}` : text;
}

function progressBar(score: number, width = 16): string {
  const filled = Math.round((score / 100) * width);
  return `${'#'.repeat(filled)}${'-'.repeat(Math.max(0, width - filled))}`;
}

function severityBadge(sev: Severity, color: boolean): string {
  switch (sev) {
    case 'error':
      return paint(color, ANSI.red + ANSI.bold, '[ERROR]');
    case 'warn':
      return paint(color, ANSI.yellow + ANSI.bold, '[WARN] ');
    case 'info':
      return paint(color, ANSI.cyan, '[INFO] ');
    case 'pass':
      return paint(color, ANSI.green, '[PASS] ');
  }
}

export function renderTerminalReport(report: AuditReport, options?: FormatOptions): string {
  const color = options?.color !== false;
  const lines: string[] = [];

  const gradeColor =
    report.score >= 80 ? ANSI.green : report.score >= 55 ? ANSI.yellow : ANSI.red;

  lines.push('');
  lines.push(
    `${paint(color, ANSI.bold + ANSI.cyan, 'pixelcheck')} ${paint(color, ANSI.dim, `v${report.version}`)} — ${report.target}`
  );
  lines.push(
    `Score: ${paint(color, ANSI.bold + gradeColor, `${report.score}/100 (${report.grade})`)}  ` +
      `Errors: ${report.summary.error}  Warnings: ${report.summary.warn}  Info: ${report.summary.info}  ` +
      paint(color, ANSI.dim, `(${report.durationMs}ms)`)
  );
  lines.push('');

  for (const page of report.pages) {
    if (report.pages.length > 1) {
      lines.push(paint(color, ANSI.bold, `Page: ${page.file} — ${page.score}/100 (${page.grade})`));
    }

    if (page.detectedPixels.length > 0) {
      lines.push(paint(color, ANSI.bold, 'Detected Pixels:'));
      for (const px of page.detectedPixels) {
        const flags = [
          px.isPlaceholder ? 'PLACEHOLDER' : '',
          px.duplicateCount > 1 ? `${px.duplicateCount}x DUPLICATE` : '',
        ]
          .filter(Boolean)
          .join(', ');
        lines.push(
          `  - ${px.platform}: ${px.id}${px.line ? ` (line ${px.line})` : ''}${flags ? ` [${flags}]` : ''}`
        );
      }
      lines.push('');
    }

    lines.push(paint(color, ANSI.bold, 'Categories:'));
    for (const cat of page.categories) {
      const catColor = cat.score >= 80 ? ANSI.green : cat.score >= 55 ? ANSI.yellow : ANSI.red;
      lines.push(
        `  ${cat.label.padEnd(28)} ${paint(color, catColor, progressBar(cat.score))} ${String(cat.score).padStart(3)}/100`
      );
    }
    lines.push('');

    const order: Severity[] = ['error', 'warn', 'info', 'pass'];
    const sorted = [...page.findings].sort(
      (a, b) => order.indexOf(a.severity) - order.indexOf(b.severity)
    );

    if (sorted.length > 0) {
      lines.push(paint(color, ANSI.bold, 'Findings:'));
      for (const f of sorted) {
        const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '';
        lines.push(
          `  ${severityBadge(f.severity, color)} ${paint(color, ANSI.bold, f.title)} ${paint(color, ANSI.dim, `(${f.ruleId}${loc ? ` @ ${loc}` : ''})`)}`
        );
        lines.push(`          ${f.message}`);
        if (f.evidence) {
          lines.push(`          ${paint(color, ANSI.dim, `Evidence: ${f.evidence}`)}`);
        }
        if (f.severity !== 'pass') {
          lines.push(`          ${paint(color, ANSI.green, `Fix: ${f.fix}`)}`);
        }
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}
