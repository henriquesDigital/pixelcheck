#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, formatReport, VERSION } from './index.js';
import { evaluatePolicy } from './scoring/score.js';
import type { AuditOptions, CategoryId, FailOnLevel, ReportFormat } from './types.js';

const VALID_FORMATS = new Set<ReportFormat>(['terminal', 'md', 'json', 'sarif']);
const VALID_FAIL_ON = new Set<FailOnLevel>(['error', 'warn', 'none']);
const VALID_CATEGORIES = new Set<CategoryId>([
  'pixels',
  'conversion',
  'social',
  'performance',
  'seo-security',
]);

export interface ParsedCliArgs {
  help: boolean;
  version: boolean;
  target?: string;
  format: ReportFormat;
  htmlPath?: string;
  outputPath?: string;
  failOn: FailOnLevel;
  minScore?: number;
  color: boolean;
  options: AuditOptions;
}

const HELP_TEXT = `pixelcheck v${VERSION} — Audit landing pages for pixels, conversion links, social previews, performance & SEO/security.

Usage:
  pixelcheck <target> [options]

Arguments:
  <target>                 Local HTML file/directory or live http(s):// URL

Options:
  --format <type>          terminal | md | json | sarif (default: terminal)
  --html <path>            Also write a standalone visual HTML report
  -o, --output <path>      Write primary output to file instead of stdout
  --check-links            Probe outbound http(s) links for broken URLs
  --timeout <ms>           HTTP timeout in ms (default: 5000)
  --fail-on <level>        error | warn | none (default: error)
  --min-score <0-100>      Fail with exit code 1 if score is below threshold
  --ignore <ruleIds>       Comma-separated rule IDs to suppress
  --only <categories>      Comma-separated: pixels,conversion,social,performance,seo-security
  --max-pages <n>          Max HTML files in local directory scan (default: 20)
  --no-color               Disable ANSI terminal colors
  -v, --version            Show version
  -h, --help               Show this help
`;

function nextArg(argv: string[], index: number, flag: string): string {
  const val = argv[index + 1];
  if (val === undefined || val.startsWith('-')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return val;
}

export function parseArgs(argv: string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = {
    help: false,
    version: false,
    format: 'terminal',
    failOn: 'error',
    color: process.env.NO_COLOR === undefined,
    options: {},
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      parsed.help = true;
      continue;
    }
    if (arg === '-v' || arg === '--version') {
      parsed.version = true;
      continue;
    }
    if (arg === '--check-links') {
      parsed.options.checkLinks = true;
      continue;
    }
    if (arg === '--no-color') {
      parsed.color = false;
      continue;
    }
    if (arg === '--format') {
      const val = nextArg(argv, i++, arg) as ReportFormat;
      if (!VALID_FORMATS.has(val)) {
        throw new Error(`Invalid --format "${val}". Use terminal, md, json, or sarif.`);
      }
      parsed.format = val;
      continue;
    }
    if (arg === '--html') {
      parsed.htmlPath = nextArg(argv, i++, arg);
      continue;
    }
    if (arg === '-o' || arg === '--output') {
      parsed.outputPath = nextArg(argv, i++, arg);
      continue;
    }
    if (arg === '--timeout') {
      const n = Number(nextArg(argv, i++, arg));
      if (!Number.isFinite(n) || n <= 0) throw new Error('Invalid --timeout value.');
      parsed.options.timeoutMs = n;
      continue;
    }
    if (arg === '--fail-on') {
      const val = nextArg(argv, i++, arg) as FailOnLevel;
      if (!VALID_FAIL_ON.has(val)) {
        throw new Error(`Invalid --fail-on "${val}". Use error, warn, or none.`);
      }
      parsed.failOn = val;
      continue;
    }
    if (arg === '--min-score') {
      const n = Number(nextArg(argv, i++, arg));
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        throw new Error('Invalid --min-score value (must be 0-100).');
      }
      parsed.minScore = n;
      continue;
    }
    if (arg === '--max-pages') {
      const n = Number(nextArg(argv, i++, arg));
      if (!Number.isInteger(n) || n <= 0) throw new Error('Invalid --max-pages value.');
      parsed.options.maxPages = n;
      continue;
    }
    if (arg === '--ignore') {
      parsed.options.ignore = nextArg(argv, i++, arg)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }
    if (arg === '--only') {
      const cats = nextArg(argv, i++, arg)
        .split(',')
        .map((s) => s.trim() as CategoryId)
        .filter(Boolean);
      for (const c of cats) {
        if (!VALID_CATEGORIES.has(c)) {
          throw new Error(`Invalid category in --only: "${c}"`);
        }
      }
      parsed.options.only = cats;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }
    if (!parsed.target) {
      parsed.target = arg;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }

  return parsed;
}

export async function runCli(
  argv: string[],
  io: { stdout: (s: string) => void; stderr: (s: string) => void } = {
    stdout: (s) => process.stdout.write(`${s}\n`),
    stderr: (s) => process.stderr.write(`${s}\n`),
  }
): Promise<number> {
  let args: ParsedCliArgs;
  try {
    args = parseArgs(argv);
  } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }

  if (args.version) {
    io.stdout(VERSION);
    return 0;
  }
  if (args.help) {
    io.stdout(HELP_TEXT);
    return 0;
  }
  if (!args.target) {
    io.stderr('Error: missing <target>. Run "pixelcheck --help" for usage.');
    return 2;
  }

  let report;
  try {
    report = await audit(args.target, args.options);
  } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }

  const primary = formatReport(report, args.format, { color: args.color });
  if (args.outputPath) {
    await fs.mkdir(path.dirname(path.resolve(args.outputPath)), { recursive: true });
    await fs.writeFile(args.outputPath, primary, 'utf8');
  } else {
    io.stdout(primary);
  }

  if (args.htmlPath) {
    const html = formatReport(report, 'html');
    await fs.mkdir(path.dirname(path.resolve(args.htmlPath)), { recursive: true });
    await fs.writeFile(args.htmlPath, html, 'utf8');
  }

  const passed = evaluatePolicy(report, args.failOn, args.minScore);
  return passed ? 0 : 1;
}

export function isDirectExecution(argv1: string | undefined, moduleUrl: string): boolean {
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isDirectExecution(process.argv[1], import.meta.url)) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      process.stderr.write(`Fatal error: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 2;
    });
}
