# `pixelcheck` v1.0 — Design Specification

**Date:** 2026-12-15  
**Repository:** `henriquesDigital/pixelcheck`  
**License:** MIT  
**Status:** Draft for User Review  

---

## 1. Overview & Positioning

`pixelcheck` is a zero-runtime-dependency, sub-second CLI, TypeScript library, and GitHub Action for auditing landing pages for ad tracking pixels, conversion link hygiene, social/WhatsApp link previews, asset performance, and SEO/security essentials.

Existing open-source tracking auditors require heavy headless browsers (such as Chromium via Playwright) or paid LLM API keys, and only inspect already-deployed URLs. `pixelcheck` differentiates itself by running in under a second with zero production dependencies and supporting **dual-mode targets**:

- **Local mode (offline):** audits a single HTML file (`./index.html`) or a static build directory (`./dist`, `./out`, `./public`) before deployment.
- **Remote mode (online):** audits a live URL (`https://example.com`) using Node's native `fetch`, inspecting HTML, HTTP status, response time, security headers, and remote asset sizes.

### Runtime & Packaging Targets
- **Runtime:** Node.js >= 20.0.0
- **Module System:** Native ESM (`"type": "module"`)
- **Language:** Strict TypeScript compiled to `dist/`
- **Runtime Dependencies:** None (`"dependencies": {}`)
- **Dev Dependencies:** `typescript` and `@types/node` only
- **Test Runner:** Native `node:test` and `node:assert/strict`

---

## 2. Non-Goals (YAGNI for v1.0)

To keep v1.0 focused, fast, and dependency-free, the following are explicitly out of scope:

- **No headless browser execution:** No Chromium, Playwright, or Puppeteer runtime; `pixelcheck` performs static HTML analysis and HTTP metadata probing.
- **No AI/LLM API calls:** Zero external AI keys, tokens, or network calls to model providers.
- **No recursive multi-URL live site spidering:** Remote mode audits the single target URL (and optionally probes its referenced links/assets); multi-page crawling is limited to local directory walks bounded by `--max-pages`.
- **No automatic HTML rewriting / codemods:** `pixelcheck` is a read-only auditor and reporter; it never modifies user source files.

---

## 3. CLI Interface & Exit Codes

### Command Syntax

```text
pixelcheck <target> [options]
```

`<target>` is either a local file/directory path or an `http://` / `https://` URL.

### Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--format <terminal\|md\|json\|sarif>` | `terminal` | Primary output format written to stdout (or `--output`). |
| `--html <path>` | — | Write a standalone single-file HTML visual report in addition to primary output. |
| `-o, --output <path>` | — | Write primary output to `<path>` instead of stdout. |
| `--check-links` | `false` | Opt-in active HTTP probing of outbound `http(s)` links (concurrency 6, `HEAD` with `GET` fallback on `405`, deduplicated URLs). |
| `--timeout <ms>` | `5000` | HTTP request timeout in milliseconds for remote fetches, asset probes, and `--check-links`. |
| `--fail-on <error\|warn\|none>` | `error` | Minimum severity that triggers exit code `1`. |
| `--min-score <0-100>` | — | Optional minimum overall score threshold; exits with code `1` if overall score is below this value. |
| `--ignore <ruleIds>` | — | Comma-separated list of rule IDs to suppress before scoring. |
| `--only <categories>` | — | Comma-separated subset of categories: `pixels,conversion,social,performance,seo-security`. |
| `--max-pages <n>` | `20` | Maximum number of HTML files to scan in a local directory, prioritizing `index.html`. |
| `--no-color` | `false` | Disable ANSI colors in terminal output (also honors the `NO_COLOR` environment variable). |
| `-v, --version` | — | Print package version and exit `0`. |
| `-h, --help` | — | Print usage help and exit `0`. |

### Exit Codes

| Code | Meaning |
| :--- | :--- |
| `0` | Audit completed and passed `--fail-on` and `--min-score` policies. |
| `1` | Audit completed but failed `--fail-on` or `--min-score` policy. |
| `2` | Invalid CLI usage/arguments or fatal target load error (missing path, invalid URL, network failure, non-HTML/non-2xx fetch failure). |

---

## 4. Programmatic API & Core Data Types

`src/index.ts` exports the public library API and all TypeScript types from `src/types.ts`:

- `audit(target: string, options?: AuditOptions): Promise<AuditReport>`
- `auditHtml(html: string, context?: Partial<LoadedPage>, options?: AuditOptions): Promise<AuditReport>`
- `formatReport(report: AuditReport, format: ReportFormat, options?: FormatOptions): string`

### Core Types (`src/types.ts`)

```typescript
export type CategoryId =
  | 'pixels'
  | 'conversion'
  | 'social'
  | 'performance'
  | 'seo-security';

export type Severity = 'error' | 'warn' | 'info' | 'pass';

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export type ReportFormat = 'terminal' | 'md' | 'json' | 'sarif' | 'html';

export type FailOnLevel = 'error' | 'warn' | 'none';

export interface Finding {
  ruleId: string;
  category: CategoryId;
  severity: Severity;
  title: string;
  message: string;
  fix: string;
  file?: string;
  line?: number;
  evidence?: string;
}

export interface DetectedPixel {
  platform:
    | 'meta-pixel'
    | 'ga4'
    | 'gtm'
    | 'google-ads'
    | 'tiktok'
    | 'linkedin'
    | 'clarity'
    | 'hotjar'
    | 'pinterest';
  id: string;
  line?: number;
  isPlaceholder: boolean;
  duplicateCount: number;
}

export interface LoadedPage {
  sourceType: 'local' | 'remote';
  target: string;
  file: string;
  baseDir?: string;
  url?: string;
  html: string;
  byteLength: number;
  statusCode?: number;
  responseTimeMs?: number;
  headers?: Record<string, string>;
}

export interface ParsedMeta {
  name?: string;
  property?: string;
  httpEquiv?: string;
  content?: string;
  charset?: string;
  line: number;
}

export interface ParsedLink {
  rel?: string;
  href?: string;
  type?: string;
  line: number;
}

export interface ParsedAnchor {
  href?: string;
  target?: string;
  rel?: string;
  text: string;
  hasClickHandler: boolean;
  hasDataToggle: boolean;
  line: number;
}

export interface ParsedImage {
  src?: string;
  alt?: string;
  width?: string;
  height?: string;
  loading?: string;
  line: number;
}

export interface ParsedHeading {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  line: number;
}

export interface ParsedScript {
  src?: string;
  type?: string;
  async: boolean;
  defer: boolean;
  inHead: boolean;
  inline: string;
  line: number;
}

export interface ParsedForm {
  action?: string;
  method?: string;
  hiddenInputNames: string[];
  line: number;
}

export interface ParsedDocument {
  htmlLang?: string;
  title?: string;
  titleLine?: number;
  metas: ParsedMeta[];
  links: ParsedLink[];
  anchors: ParsedAnchor[];
  images: ParsedImage[];
  headings: ParsedHeading[];
  scripts: ParsedScript[];
  noscripts: Array<{ content: string; line: number }>;
  forms: ParsedForm[];
}

export interface CategoryScore {
  category: CategoryId;
  label: string;
  weight: number;
  score: number;
  counts: Record<Severity, number>;
}

export interface PageAuditResult {
  file: string;
  url?: string;
  score: number;
  grade: Grade;
  detectedPixels: DetectedPixel[];
  categories: CategoryScore[];
  findings: Finding[];
}

export interface AuditReport {
  tool: 'pixelcheck';
  version: string;
  target: string;
  sourceType: 'local' | 'remote';
  timestamp: string;
  durationMs: number;
  score: number;
  grade: Grade;
  summary: Record<Severity, number>;
  pages: PageAuditResult[];
}

export interface AuditOptions {
  checkLinks?: boolean;
  timeoutMs?: number;
  ignore?: string[];
  only?: CategoryId[];
  maxPages?: number;
}

export interface FormatOptions {
  color?: boolean;
}
```

---

## 5. Architecture & Module Boundaries

The codebase is organized into focused, single-purpose modules under `src/`:

```text
src/
├── cli.ts                  # Argument parsing, execution, exit code policy
├── index.ts                # Public library entry point
├── types.ts                # Shared domain types
├── loaders/
│   ├── local.ts            # Local file & directory loader + safe asset resolver
│   └── remote.ts           # Native fetch loader + concurrent HEAD/GET probe
├── parser/
│   └── html.ts             # Zero-dependency single-pass HTML tokenizer/extractor
├── rules/
│   ├── context.ts          # RuleContext interface & shared helpers
│   ├── pixels.ts           # Category 1: Pixels & Tracking
│   ├── conversion.ts       # Category 2: Conversion & Links
│   ├── social.ts           # Category 3: Social / WhatsApp Previews (OG/Twitter)
│   ├── performance.ts      # Category 4: Performance & Asset Weight
│   └── seo-security.ts     # Category 5: SEO & Basic Security
├── scoring/
│   └── score.ts            # Category & overall scoring + grade mapping
└── reporters/
    ├── terminal.ts         # ANSI terminal report
    ├── html.ts             # Standalone single-file visual HTML report
    ├── markdown.ts         # GFM scorecard & table for PRs
    ├── json.ts             # Structured JSON output
    └── sarif.ts            # SARIF 2.1.0 output for GitHub Code Scanning
```

### 5.1 Loaders (`src/loaders/`)

#### `src/loaders/local.ts`
- Accepts a path to a single `.html`/`.htm` file or a directory.
- When given a directory, recursively collects `.html`/`.htm` files while skipping `node_modules`, `.git`, `.next`, `.nuxt`, `.svelte-kit`, `.cache`, and `vendor`.
- Sorts `index.html` (and root-level files) first, then alphabetically, truncating at `maxPages` (default `20`).
- Provides a safe local asset resolution helper that strips query strings (`?v=2`) and fragments (`#hash`), decodes URI components safely, resolves relative paths against the HTML file's directory (or `baseDir` for root-relative `/...` paths), blocks path traversal outside `baseDir`, and returns existence and disk byte size.

#### `src/loaders/remote.ts`
- Validates `http:` / `https:` URLs and fetches with `AbortSignal.timeout(timeoutMs)` and `User-Agent: pixelcheck/1.0`.
- Records final `url` (after redirects), `statusCode`, `responseTimeMs`, lowercase `headers`, and `byteLength`.
- Rejects non-2xx responses or non-HTML `Content-Type` payloads with a clear error (surfaced as exit code `2` in CLI).
- Provides a shared concurrent probe helper (max concurrency `6`, deduplicated by URL) using `HEAD` with `GET` fallback when `HEAD` returns `405` or `501`, returning status, `content-type`, and `content-length` for `og:image`, `<img>` assets, and `--check-links` targets.

### 5.2 HTML Parser (`src/parser/html.ts`)

- Zero-dependency, single-pass HTML scanner tracking 1-based line numbers by counting newlines.
- Strips/skips HTML comments (`<!-- ... -->`) while still advancing line counters, ensuring commented-out pixels, meta tags, or links never produce false positives.
- Extracts `<html lang>`, `<title>`, `<meta>`, `<link>`, `<a>` (including `onclick` / `data-bs-toggle` / `data-toggle` presence), `<img>`, `<h1>`–`<h6>`, `<script>` (recording `inHead`, `async`, `defer`, `type`, `src`, and inline body), `<noscript>` bodies, and `<form>` (including hidden `<input name="...">` fields).
- Decodes common HTML entities (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`, `&nbsp;`, numeric entities) cleanly for text inspection.

### 5.3 Audit Rules (`src/rules/`)

All 5 rule modules share a common `RuleContext` containing `{ page, doc, options, checkLocalAsset, probeRemoteUrl }` and return `Promise<Finding[]>` (plus `DetectedPixel[]` from `pixels.ts`).

#### Category 1: `pixels.ts` — Pixels & Tracking (Weight: `25`)
Detects **Meta Pixel** (`fbq('init', '...')` / `connect.facebook.net`), **GA4** (`G-XXXXXXXXXX`), **GTM** (`GTM-XXXXXXX`), **Google Ads** (`AW-XXXXXXXXX`), **TikTok Pixel** (`ttq.load('...')`), **LinkedIn Insight** (`_linkedin_partner_id`), **Microsoft Clarity** (`clarity("set", ...)` / `clarity.ms/tag/...`), **Hotjar** (`hjid`), and **Pinterest** (`pintrk('load', ...)`).

| Rule ID | Severity | Condition |
| :--- | :--- | :--- |
| `pixels/detected-summary` | `pass` | At least one valid tracking pixel/tag detected; summarizes platforms and IDs. |
| `pixels/no-tracking-detected` | `info` | Zero tracking scripts or pixels detected on the page. |
| `pixels/placeholder-id` | `error` | Detected ID matches known placeholder patterns (e.g., `YOUR_PIXEL_ID`, `G-XXXX`, `GTM-XXXX`, `0000000000`, `1234567890`). |
| `pixels/duplicate-init` | `error` | Same platform + ID initialized more than once on the same page (fires duplicate events). |
| `pixels/multiple-gtm-containers` | `warn` | More than one distinct GTM container ID loaded on the page. |
| `pixels/meta-missing-pageview` | `warn` | Meta Pixel initialized via `fbq('init', ...)` without `fbq('track', 'PageView')`. |
| `pixels/meta-missing-noscript` | `warn` | Meta Pixel script present without matching `<noscript>` `facebook.com/tr?id=...` fallback. |
| `pixels/ga4-and-gtm-overlap` | `warn` | Direct `gtag('config', 'G-...')` present alongside GTM (risk of double-counting pageviews). |
| `pixels/consent-mode-missing` | `info` | Tracking pixels present without `gtag('consent', 'default', ...)` or recognized CMP/consent hook. |

#### Category 2: `conversion.ts` — Conversion & Links (Weight: `20`)

| Rule ID | Severity | Condition |
| :--- | :--- | :--- |
| `conversion/whatsapp-invalid-phone` | `error` / `warn` | `wa.me/` or `api.whatsapp.com/send` link with missing/malformed digits (`error`), or 10–11 digit number likely missing country code such as `+55` (`warn`). |
| `conversion/whatsapp-unencoded-text` | `warn` | WhatsApp `text=` parameter contains unencoded spaces or raw special characters. |
| `conversion/dead-anchor` | `warn` | `<a>` with `href=""`, `javascript:void(0)`, `javascript:;`, or bare `#` without `onclick` or `data-toggle`/`data-bs-toggle`. |
| `conversion/broken-local-asset` | `error` | Local mode only: `<img src>`, `<script src>`, `<link href>`, or local relative `<a href>` target does not exist on disk. |
| `conversion/broken-remote-link` | `error` | When `--check-links` is enabled: outbound `http(s)` link returns HTTP status >= 400 or network/timeout error. |
| `conversion/mixed-content` | `error` / `warn` | Page loaded over `https://` (`error`) or local file (`warn`) references insecure `http://` script, stylesheet, or image. |
| `conversion/form-missing-action` | `warn` | `<form>` has no `action` attribute and no JS submit/handler indicator. |
| `conversion/utm-preservation-hint` | `info` | Page contains forms or outbound checkout/WhatsApp links without UTM hidden inputs or UTM forwarding script detected. |

#### Category 3: `social.ts` — Social & WhatsApp Previews (Weight: `15`)

| Rule ID | Severity | Condition |
| :--- | :--- | :--- |
| `social/missing-og-title` | `warn` | Missing `<meta property="og:title">`. |
| `social/missing-og-description` | `warn` | Missing `<meta property="og:description">`. |
| `social/missing-og-image` | `error` | Missing `<meta property="og:image">`. |
| `social/og-image-relative` | `error` | `og:image` uses a relative path instead of an absolute `https://` URL (breaks WhatsApp/Facebook/LinkedIn previews). |
| `social/og-image-http` | `warn` | `og:image` uses insecure `http://` instead of `https://`. |
| `social/og-image-format` | `warn` | `og:image` points to `.svg` or `.webp`, which many social/messaging crawlers fail to render. |
| `social/og-image-too-large` | `warn` / `error` | `og:image` exceeds `300 KB` (`warn`) or `1 MB` (`error`), risking WhatsApp/Facebook preview timeout. |
| `social/missing-og-url` | `info` | Missing `<meta property="og:url">`. |
| `social/missing-twitter-card` | `info` | Missing `<meta name="twitter:card">`. |

#### Category 4: `performance.ts` — Performance & Asset Weight (Weight: `20`)

| Rule ID | Severity | Condition |
| :--- | :--- | :--- |
| `perf/image-too-large` | `warn` / `error` | Local or probed image exceeds `500 KB` (`warn`) or `1 MB` (`error`). |
| `perf/unoptimized-image-format` | `warn` | Image uses `.bmp`, or `.png`/`.gif` larger than `300 KB` (suggest WebP/AVIF). |
| `perf/image-missing-dimensions` | `warn` | `<img>` missing `width` or `height` attributes (CLS risk); aggregated into a single finding when more than 3 images match. |
| `perf/image-missing-lazy` | `info` | 3rd+ `<img>` in document order lacks `loading="lazy"`; aggregated into a single finding when more than 3 images match. |
| `perf/render-blocking-script` | `warn` | `<script src="...">` inside `<head>` without `async`, `defer`, or `type="module"`. |
| `perf/html-too-large` | `warn` / `error` | HTML document size exceeds `200 KB` (`warn`) or `500 KB` (`error`). |
| `perf/inline-base64-bloat` | `warn` | Inline `data:` URI exceeds `32 KB`. |

#### Category 5: `seo-security.ts` — SEO & Basic Security (Weight: `20`)

| Rule ID | Severity | Condition |
| :--- | :--- | :--- |
| `seo/missing-title` | `error` | Missing or empty `<title>`. |
| `seo/title-length` | `warn` | `<title>` length < 15 or > 65 characters. |
| `seo/missing-description` | `warn` | Missing or empty `<meta name="description">`. |
| `seo/description-length` | `info` | Meta description length < 50 or > 165 characters. |
| `seo/accidental-noindex` | `error` | `<meta name="robots" content="...noindex...">` or HTTP `X-Robots-Tag: noindex` header present. |
| `seo/missing-h1` | `warn` | Zero `<h1>` elements on the page. |
| `seo/multiple-h1` | `info` | More than one `<h1>` element on the page. |
| `seo/missing-viewport` | `error` | Missing `<meta name="viewport">`. |
| `seo/missing-lang` | `warn` | Missing `lang` attribute on `<html>`. |
| `seo/missing-canonical` | `info` | Missing `<link rel="canonical">`. |
| `seo/missing-favicon` | `info` | Missing `<link rel="icon">` or `shortcut icon`. |
| `seo/image-missing-alt` | `warn` | `<img>` missing `alt` attribute (excluding decorative `alt=""`); aggregated into a single finding when more than 3 images match. |
| `security/leaked-secret` | `error` | HTML/inline script contains Meta token (`EAA...` >= 40 chars), Stripe secret (`sk_live_...`), OpenAI (`sk-...`), AWS (`AKIA...`), or GitHub (`ghp_...`). Evidence is ALWAYS redacted. |
| `security/no-https` | `error` | Remote mode only: final URL uses `http://` instead of `https://`. |
| `security/missing-headers` | `info` | Remote mode only: missing `strict-transport-security`, `x-content-type-options`, `referrer-policy`, or clickjacking protection (`x-frame-options` / CSP `frame-ancestors`). |

### 5.4 Scoring (`src/scoring/score.ts`)

- **Per-category score:** starts at `100`, subtracting `25` per `error`, `8` per `warn`, `2` per `info`, and `0` per `pass`, clamped to `[0, 100]`.
- **Page overall score:** weighted average across active categories (normalized by sum of active category weights when `--only` filters categories).
- **Multi-page report score:** rounded arithmetic mean of audited page scores.
- **Grade mapping:**
  - `A`: `90–100`
  - `B`: `80–89`
  - `C`: `70–79`
  - `D`: `55–69`
  - `F`: `0–54`

### 5.5 Reporters (`src/reporters/`)

- `terminal.ts`: ANSI-formatted output (respecting `--no-color` and `NO_COLOR`) with executive header (target, score, grade, duration), detected pixels table, category progress bars, and findings grouped by severity with `file:line` and actionable `Fix:` lines.
- `html.ts`: Self-contained single-file HTML report (inline CSS + minimal vanilla JS, zero external CDN/font requests) featuring an SVG radial score gauge, category cards, detected pixels list, and severity/category filterable findings table. All user-controlled strings are HTML-escaped.
- `markdown.ts`: GitHub-Flavored Markdown report with score badge summary, category scorecard table, detected pixels, and findings table suitable for PR comments and CI job summaries.
- `json.ts`: Pretty-printed JSON serialization of `AuditReport`.
- `sarif.ts`: Valid SARIF 2.1.0 JSON mapping `error` -> `error`, `warn` -> `warning`, `info` -> `note`, omitting `pass` findings, for native GitHub Code Scanning / Security tab integration.

---

## 6. Error Handling & Security Hygiene

1. **Path Traversal Protection:** Local asset resolution normalizes paths and rejects any path resolving outside `baseDir` without crashing on malformed URLs, query parameters, or fragments.
2. **Resilient Remote Fetching:** Invalid URLs, DNS failures, timeouts, non-2xx HTTP responses, and non-HTML content types fail fast with human-readable error messages and exit code `2`.
3. **Secret Redaction:** `security/leaked-secret` never outputs full matched credentials in terminal, JSON, Markdown, HTML, or SARIF reports; matches are masked to `<prefix>****<last4>`.
4. **XSS Prevention:** `html.ts` escapes `&`, `<`, `>`, `"`, and `'` on every untrusted string (page title, URL, evidence, file path, pixel ID) before embedding in the HTML report.

---

## 7. Testing Strategy & Open-Source Deliverables

### Testing Strategy
- Built with Node's native `node:test` runner (`npm test` runs `npm run build && node --test dist/tests/**/*.test.js`).
- Deterministic local `node:http` test server inside tests for remote loader, security headers, `og:image` probing, and `--check-links` tests — zero external internet dependency in CI.
- Dedicated test suites covering:
  - `parser/html.test.ts`
  - `rules/pixels.test.ts`
  - `rules/conversion.test.ts`
  - `rules/social.test.ts`
  - `rules/performance.test.ts`
  - `rules/seo-security.test.ts`
  - `scoring/score.test.ts`
  - `loaders/local.test.ts` & `loaders/remote.test.ts`
  - `reporters/reporters.test.ts` (all 5 formats, including SARIF schema structure & HTML escaping)
  - `cli.test.ts` (end-to-end subprocess checks for exit codes `0`, `1`, `2`, `--html`, `--format`, `--only`, `--ignore`)

### Open-Source Repository Deliverables
- `action.yml` (composite GitHub Action exposing `target`, `format`, `fail-on`, `min-score`, `check-links`, `sarif-file` outputs)
- `.github/workflows/ci.yml` (Node 20 & 22 matrix on Ubuntu/Windows running build + tests)
- `.github/ISSUE_TEMPLATE/bug_report.md`, `.github/ISSUE_TEMPLATE/feature_request.md`, `.github/PULL_REQUEST_TEMPLATE.md`
- `README.md` (English, global-first with quickstart, rule catalog, CI/SARIF usage)
- `README.pt-BR.md` (Brazilian Portuguese documentation)
- `LICENSE` (MIT), `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`
