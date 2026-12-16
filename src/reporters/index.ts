import type { AuditReport, FormatOptions, ReportFormat } from '../types.js';
import { renderHtmlReport } from './html.js';
import { renderJsonReport } from './json.js';
import { renderMarkdownReport } from './markdown.js';
import { renderSarifReport } from './sarif.js';
import { renderTerminalReport } from './terminal.js';

export function formatReport(
  report: AuditReport,
  format: ReportFormat,
  options?: FormatOptions
): string {
  switch (format) {
    case 'terminal':
      return renderTerminalReport(report, options);
    case 'html':
      return renderHtmlReport(report);
    case 'md':
      return renderMarkdownReport(report);
    case 'json':
      return renderJsonReport(report);
    case 'sarif':
      return renderSarifReport(report);
  }
}
