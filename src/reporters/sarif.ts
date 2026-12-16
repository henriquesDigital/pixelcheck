import type { AuditReport, Severity } from '../types.js';

function mapLevel(severity: Severity): 'error' | 'warning' | 'note' {
  if (severity === 'error') return 'error';
  if (severity === 'warn') return 'warning';
  return 'note';
}

export function renderSarifReport(report: AuditReport): string {
  const rulesMap = new Map<
    string,
    {
      id: string;
      name: string;
      shortDescription: { text: string };
      help: { text: string };
    }
  >();

  const results: Array<{
    ruleId: string;
    level: 'error' | 'warning' | 'note';
    message: { text: string };
    locations?: Array<{
      physicalLocation: {
        artifactLocation: { uri: string };
        region?: { startLine: number };
      };
    }>;
  }> = [];

  for (const page of report.pages) {
    for (const f of page.findings) {
      if (f.severity === 'pass') continue;

      if (!rulesMap.has(f.ruleId)) {
        rulesMap.set(f.ruleId, {
          id: f.ruleId,
          name: f.title,
          shortDescription: { text: f.title },
          help: { text: f.fix },
        });
      }

      const result: (typeof results)[number] = {
        ruleId: f.ruleId,
        level: mapLevel(f.severity),
        message: { text: `${f.message} Fix: ${f.fix}` },
      };

      if (f.file) {
        result.locations = [
          {
            physicalLocation: {
              artifactLocation: { uri: f.file },
              ...(f.line ? { region: { startLine: f.line } } : {}),
            },
          },
        ];
      }

      results.push(result);
    }
  }

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'pixelcheck',
            version: report.version,
            informationUri: 'https://github.com/henriquesDigital/pixelcheck',
            rules: [...rulesMap.values()],
          },
        },
        results,
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}
