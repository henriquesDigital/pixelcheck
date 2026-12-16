# pixelcheck v1.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `pixelcheck` v1.0 — a zero-runtime-dependency TypeScript CLI, library, and GitHub Action that audits local HTML builds and live landing page URLs across tracking pixels, conversion links, social previews, asset performance, and SEO/security.

**Architecture:** Modular pipeline (`loaders` -> zero-dependency single-pass `parser` -> 5 isolated `rules` modules sharing `RuleContext` -> weighted `scoring` engine -> 5 `reporters` + CLI/API entry points), compiled via strict `tsc` to `dist/` and verified via Node's native `node:test`.

**Tech Stack:** TypeScript (strict ESM), Node.js >= 20.0.0, native `fetch`, native `node:test` + `node:assert/strict`, `node:http` for deterministic remote tests.

**Spec:** `docs/superpowers/specs/2026-12-15-pixelcheck-design.md`

---

## Global Constraints

- Node.js `>= 20.0.0`, `"type": "module"`, strict TypeScript compiled to `dist/`.
- `"dependencies": {}` (zero runtime dependencies); `"devDependencies"` limited to `typescript` and `@types/node`.
- Repository: `henriquesDigital/pixelcheck`, MIT License, Author `henriquesDigital`.
- Tests run via `npm test` (`npm run build && node --test dist/tests/**/*.test.js`) with zero external internet access.
- Read-only auditor: never mutates user HTML files.
- All project files reside under `E:\AntigravityProjetos\pixelcheck`.

---

## Review Focus

1. **Commented-out HTML tags (`<!-- fbq('init', ...) -->`, `<!-- <meta name="robots" content="noindex"> -->`):** Parser must skip HTML comments while incrementing 1-based line numbers so commented-out pixels or noindex tags never produce false positives or drift line numbers (pinned in Task 2 & Task 3).
2. **Local asset URLs with query strings, fragments, URL-encoded spaces, and path traversal (`./hero%20banner.png?v=2#top`, `../../etc/passwd`):** Local asset resolver must strip `?`/`#`, safely decode URI without throwing on malformed `%`, and reject paths escaping `baseDir` (pinned in Task 8).
3. **Secret redaction across all outputs:** Any `security/leaked-secret` match (`EAA...`, `sk_live_...`, `sk-...`, `AKIA...`, `ghp_...`) must NEVER appear unredacted in `Finding.evidence` or in Terminal/HTML/Markdown/JSON/SARIF outputs (pinned in Task 6 & Task 9).
4. **XSS payloads in untrusted HTML metadata:** Malicious `<title>`, `og:title`, URL, or snippet content must be HTML-escaped (`&`, `<`, `>`, `"`, `'`) in `html.ts` so opening `--html` never executes injected script (pinned in Task 9).
5. **Remote fetch failures, redirects, non-HTML responses, and `405`/`501` on `HEAD` probes:** Remote loader must reject non-2xx and non-HTML with exit code `2`, record final redirected URL for HTTPS checks, and probe helper must fall back from `HEAD` to `GET` on `405`/`501` with bounded concurrency `6` and timeout (pinned in Task 8 & Task 10).

---

## File Map

| File | Responsibility |
| :--- | :--- |
| `package.json`, `tsconfig.json`, `.gitignore` | Strict ESM TypeScript build, `bin` entry, zero-dep manifest, test script |
| `src/types.ts`, `src/version.ts` | Shared domain types (`Finding`, `DetectedPixel`, `AuditReport`, etc.) and `VERSION` |
| `src/parser/html.ts` | Zero-dep single-pass HTML scanner with 1-based line tracking and comment skipping |
| `src/rules/context.ts` | `RuleContext`, `LocalAssetInfo`, `RemoteProbeInfo`, shared URL/evidence helpers |
| `src/rules/pixels.ts` | Category 1 (`pixels`, weight 25): 9 platforms, 9 rules |
| `src/rules/conversion.ts` | Category 2 (`conversion`, weight 20): 8 rules (WhatsApp, dead links, mixed content, forms, UTMs) |
| `src/rules/social.ts` | Category 3 (`social`, weight 15): 9 rules (OG & Twitter Card validation + image size probe) |
| `src/rules/performance.ts` | Category 4 (`performance`, weight 20): 7 rules (image weight, lazy, dims, blocking scripts, HTML/base64 size) |
| `src/rules/seo-security.ts` | Category 5 (`seo-security`, weight 20): 15 rules (SEO tags, `noindex`, redacted secret scan, HTTPS, headers) |
| `src/scoring/score.ts` | Per-category & weighted page/report scoring, `A–F` grade mapping, exit policy evaluation |
| `src/loaders/local.ts` | Local file/directory HTML discovery (`maxPages`, `index.html` first) + safe asset resolver |
| `src/loaders/remote.ts` | Native `fetch` page loader + deduplicated concurrent `HEAD`/`GET` remote prober |
| `src/reporters/{terminal,html,markdown,json,sarif,index}.ts` | All 5 report formatters + unified `formatReport()` dispatcher |
| `src/index.ts`, `src/cli.ts` | Public library API (`audit`, `auditHtml`, `formatReport`) and CLI (`parseArgs`, `runCli`) |
| `tests/**/*.test.ts` | Unit and end-to-end tests using `node:test` + `node:assert/strict` + local `node:http` server |
| `action.yml`, `.github/**`, `fixtures/**`, docs | Composite GitHub Action, CI workflow, templates, sample landing fixture, MIT license, EN/PT-BR docs |

---

### Task 1: Project Scaffold, TypeScript Config & Core Types

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `.gitignore`
- Create: `src/types.ts`
- Create: `src/version.ts`
- Test: `tests/types.test.ts`

**Interfaces:**
- Produces: all exported types from `src/types.ts` (`CategoryId`, `Severity`, `Grade`, `ReportFormat`, `FailOnLevel`, `Finding`, `DetectedPixel`, `LoadedPage`, `ParsedMeta`, `ParsedLink`, `ParsedAnchor`, `ParsedImage`, `ParsedHeading`, `ParsedScript`, `ParsedForm`, `ParsedDocument`, `CategoryScore`, `PageAuditResult`, `AuditReport`, `AuditOptions`, `FormatOptions`) and `VERSION: string` from `src/version.ts`.

- [ ] **Step 1: Create `package.json`, `tsconfig.json`, and `.gitignore`**
  - `package.json`: `"name": "pixelcheck"`, `"version": "1.0.0"`, `"type": "module"`, `"engines": { "node": ">=20.0.0" }`, `"bin": { "pixelcheck": "./dist/src/cli.js" }`, `"main": "./dist/src/index.js"`, `"types": "./dist/src/index.d.ts"`, `"exports": { ".": { "types": "./dist/src/index.d.ts", "import": "./dist/src/index.js" } }`, `"files": ["dist/src", "action.yml", "LICENSE", "README.md", "README.pt-BR.md"]`, `"dependencies": {}`, `"devDependencies": { "typescript": "^5.7.0", "@types/node": "^22.0.0" }`, scripts: `"build": "tsc"`, `"test": "npm run build && node --test dist/tests/**/*.test.js"`, `"typecheck": "tsc --noEmit"`.
  - `tsconfig.json`: `target: "ES2022"`, `module: "NodeNext"`, `moduleResolution: "NodeNext"`, `rootDir: "."`, `outDir: "dist"`, `strict: true`, `declaration: true`, `esModuleInterop: true`, `skipLibCheck: true`, `include: ["src/**/*.ts", "tests/**/*.ts"]`.
  - `.gitignore`: `node_modules/`, `dist/`, `*.tsbuildinfo`, `.DS_Store`, `coverage/`.
  - Install devDependencies with `npm install`.

- [ ] **Step 2: Write the failing test `tests/types.test.ts`**

```typescript
import test from 'node:test';
import assert from 'node:assert/strict';
import { VERSION } from '../src/version.js';
import type { AuditReport, CategoryId, Severity } from '../src/types.js';

test('VERSION is 1.0.0 and core types compile', () => {
  assert.equal(VERSION, '1.0.0');
  const cat: CategoryId = 'pixels';
  const sev: Severity = 'error';
  const report: Pick<AuditReport, 'tool' | 'version'> = { tool: 'pixelcheck', version: VERSION };
  assert.equal(cat, 'pixels');
  assert.equal(sev, 'error');
  assert.equal(report.tool, 'pixelcheck');
});
```

- [ ] **Step 3: Run test to verify it fails**
  - Run: `npm test`
  - Expected: FAIL (`tsc` errors because `src/version.ts` and `src/types.ts` do not exist).

- [ ] **Step 4: Implement `src/types.ts` and `src/version.ts`**
  - Copy the exact interfaces from Section 4 of `docs/superpowers/specs/2026-12-15-pixelcheck-design.md` into `src/types.ts`.
  - Export `export const VERSION = '1.0.0';` from `src/version.ts`.

- [ ] **Step 5: Run test to verify it passes and commit**
  - Run: `npm test`
  - Expected: PASS (`1` test passing).
  - Commit: `git add package.json package-lock.json tsconfig.json .gitignore src/types.ts src/version.ts tests/types.test.ts && git commit -m "chore: scaffold pixelcheck TypeScript project and core types"`

---

### Task 2: Zero-Dependency HTML Parser

**Files:**
- Create: `src/parser/html.ts`
- Test: `tests/parser/html.test.ts`

**Interfaces:**
- Consumes: `ParsedDocument`, `ParsedMeta`, `ParsedLink`, `ParsedAnchor`, `ParsedImage`, `ParsedHeading`, `ParsedScript`, `ParsedForm` from `src/types.ts`.
- Produces: `parseHtml(html: string): ParsedDocument`, `decodeHtmlEntities(input: string): string` in `src/parser/html.ts`.

- [ ] **Step 1: Write the failing test `tests/parser/html.test.ts`**
  - Assert extraction of `<html lang="pt-BR">`, `<title>` (with entity `&amp;` decoded) and `titleLine`.
  - Assert `<meta>` (`name`, `property`, `http-equiv`, `content`, `charset`), `<link>`, `<a>` (`href`, `text`, `hasClickHandler`, `hasDataToggle`), `<img>` (`src`, `alt`, `width`, `height`, `loading`), `<h1>`–`<h6>`, `<script>` (`inHead`, `async`, `defer`, `type`, `src`, `inline`), `<noscript>`, and `<form>` (`action`, `method`, `hiddenInputNames`).
  - **Review Focus #1 pinned test:** Assert that commented-out tags (`<!-- <script>fbq('init', '999');</script> <meta name="robots" content="noindex"> -->` spanning multiple lines) are ignored AND subsequent real tags still report exact 1-based `line` numbers.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npm test`
  - Expected: FAIL (`src/parser/html.ts` not found).

- [ ] **Step 3: Implement `parseHtml(html: string): ParsedDocument` in `src/parser/html.ts`**
  - Single-pass character/index scanner tracking 1-based line numbers by counting `\n`.
  - Skip `<!-- ... -->` comments while advancing line counters.
  - Track whether scanner is currently inside `<head>...</head>` so `ParsedScript.inHead` is accurate; capture `<script>...</script>`, `<noscript>...</noscript>`, `<title>...</title>`, `<h1>`–`<h6>`, `<a>...</a>`, and `<form>...</form>` bodies/children accurately.
  - Implement `decodeHtmlEntities` for `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`, `&apos;`, `&nbsp;`, and numeric `&#123;` / `&#x1F;`.

- [ ] **Step 4: Run test to verify it passes and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/parser/html.ts tests/parser/html.test.ts && git commit -m "feat: add zero-dependency line-aware HTML parser"`

---

### Task 3: Rule Context & Category 1 — Pixels & Tracking

**Files:**
- Create: `src/rules/context.ts`
- Create: `src/rules/pixels.ts`
- Test: `tests/rules/pixels.test.ts`

**Interfaces:**
- Consumes: `LoadedPage`, `ParsedDocument`, `AuditOptions`, `Finding`, `DetectedPixel`, `CategoryId` from `src/types.ts`.
- Produces:
  - `src/rules/context.ts`: `LocalAssetInfo { exists: boolean; byteLength?: number; resolvedPath?: string }`, `RemoteProbeInfo { ok: boolean; status?: number; contentType?: string; contentLength?: number; error?: string }`, `RuleContext { page: LoadedPage; doc: ParsedDocument; options: AuditOptions; checkLocalAsset(ref: string): Promise<LocalAssetInfo>; probeRemoteUrl(url: string): Promise<RemoteProbeInfo> }`, and helper `isHttpUrl(v: string): boolean`.
  - `src/rules/pixels.ts`: `auditPixels(ctx: RuleContext): { findings: Finding[]; detectedPixels: DetectedPixel[] }`.

- [ ] **Step 1: Write the failing test `tests/rules/pixels.test.ts`**
  - Test detection of all 9 platforms: Meta Pixel, GA4, GTM, Google Ads (`AW-`), TikTok, LinkedIn, Clarity, Hotjar, Pinterest.
  - Assert `pixels/detected-summary` (`pass`) on valid setup, `pixels/no-tracking-detected` (`info`) on empty page.
  - Assert `pixels/placeholder-id` (`error`) for `YOUR_PIXEL_ID` / `G-XXXX` / `GTM-XXXX` / `1234567890`.
  - Assert `pixels/duplicate-init` (`error`) when same platform + ID initialized twice; `pixels/multiple-gtm-containers` (`warn`) for 2 distinct GTM IDs.
  - Assert `pixels/meta-missing-pageview` (`warn`), `pixels/meta-missing-noscript` (`warn`), `pixels/ga4-and-gtm-overlap` (`warn`), `pixels/consent-mode-missing` (`info`).
  - **Review Focus #1 pinned test:** Commented-out `fbq('init', '111222333')` produces zero detected pixels.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npm test`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/rules/context.ts` and `src/rules/pixels.ts`**
  - Match patterns across inline scripts, `<script src>`, and `<noscript>` snippets; deduplicate by `(platform, id)` while counting init occurrences for `duplicateCount`.
  - Implement all 9 `pixels/*` rules with clear `title`, `message`, `fix`, `line`, and `evidence`.

- [ ] **Step 4: Run test to verify it passes and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/rules/context.ts src/rules/pixels.ts tests/rules/pixels.test.ts && git commit -m "feat: implement rule context and pixels tracking audit rules"`

---

### Task 4: Category 2 — Conversion & Links

**Files:**
- Create: `src/rules/conversion.ts`
- Test: `tests/rules/conversion.test.ts`

**Interfaces:**
- Consumes: `RuleContext` from `src/rules/context.ts`, `Finding` from `src/types.ts`.
- Produces: `auditConversion(ctx: RuleContext): Promise<Finding[]>` in `src/rules/conversion.ts`.

- [ ] **Step 1: Write the failing test `tests/rules/conversion.test.ts`**
  - Assert `conversion/whatsapp-invalid-phone` (`error` for `https://wa.me/abc` or missing phone; `warn` for 10–11 digit BR number without `55`; pass when `5511999998888`).
  - Assert `conversion/whatsapp-unencoded-text` (`warn` when `text=` has raw spaces).
  - Assert `conversion/dead-anchor` (`warn` for `href=""`, `javascript:void(0)`, `javascript:;`, `#` without handler; no warn when `onclick` or `data-bs-toggle` is present).
  - Assert `conversion/broken-local-asset` (`error` via mocked `checkLocalAsset` returning `{ exists: false }`).
  - Assert `conversion/broken-remote-link` (`error` when `options.checkLinks === true` and `probeRemoteUrl` returns `{ ok: false, status: 404 }`; skipped when `checkLinks` is false).
  - Assert `conversion/mixed-content` (`error` on `https://` page, `warn` on local page for `http://` assets).
  - Assert `conversion/form-missing-action` (`warn`) and `conversion/utm-preservation-hint` (`info` when forms/WhatsApp links exist without UTM hidden inputs or UTM script).

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npm test`
  - Expected: FAIL.

- [ ] **Step 3: Implement `auditConversion(ctx: RuleContext): Promise<Finding[]>` in `src/rules/conversion.ts`**
  - Probe outbound `http(s)` anchors via `ctx.probeRemoteUrl` only when `ctx.options.checkLinks` is true; check local assets only when `ctx.page.sourceType === 'local'`.

- [ ] **Step 4: Run test to verify it passes and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/rules/conversion.ts tests/rules/conversion.test.ts && git commit -m "feat: implement conversion and link hygiene audit rules"`

---

### Task 5: Category 3 — Social Previews & Category 4 — Performance

**Files:**
- Create: `src/rules/social.ts`
- Create: `src/rules/performance.ts`
- Test: `tests/rules/social.test.ts`
- Test: `tests/rules/performance.test.ts`

**Interfaces:**
- Consumes: `RuleContext` from `src/rules/context.ts`, `Finding` from `src/types.ts`.
- Produces: `auditSocial(ctx: RuleContext): Promise<Finding[]>` in `src/rules/social.ts`, `auditPerformance(ctx: RuleContext): Promise<Finding[]>` in `src/rules/performance.ts`.

- [ ] **Step 1: Write failing tests `tests/rules/social.test.ts` and `tests/rules/performance.test.ts`**
  - `social.test.ts`: assert all 9 rules (`social/missing-og-title`, `social/missing-og-description`, `social/missing-og-image`, `social/og-image-relative`, `social/og-image-http`, `social/og-image-format` for `.svg`/`.webp`, `social/og-image-too-large` `warn` > 300 KB and `error` > 1 MB via `probeRemoteUrl`/`checkLocalAsset`, `social/missing-og-url`, `social/missing-twitter-card`).
  - `performance.test.ts`: assert all 7 rules (`perf/image-too-large` `warn` > 500 KB and `error` > 1 MB, `perf/unoptimized-image-format` for `.bmp` and `.png`/`.gif` > 300 KB, `perf/image-missing-dimensions`, `perf/image-missing-lazy` from 3rd `<img>` onward, `perf/render-blocking-script` for `<head>` `<script src>` without `async`/`defer`/`type="module"`, `perf/html-too-large` `warn` > 200 KB and `error` > 500 KB, `perf/inline-base64-bloat` > 32 KB). Also assert aggregation into 1 finding when > 3 images trigger `perf/image-missing-dimensions` or `perf/image-missing-lazy`.

- [ ] **Step 2: Run tests to verify they fail**
  - Run: `npm test`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/rules/social.ts` and `src/rules/performance.ts`**
  - Match exact thresholds and aggregation behavior (> 3 images -> 1 finding listing count & sample lines).

- [ ] **Step 4: Run tests to verify they pass and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/rules/social.ts src/rules/performance.ts tests/rules/social.test.ts tests/rules/performance.test.ts && git commit -m "feat: implement social preview and asset performance audit rules"`

---

### Task 6: Category 5 — SEO & Basic Security

**Files:**
- Create: `src/rules/seo-security.ts`
- Test: `tests/rules/seo-security.test.ts`

**Interfaces:**
- Consumes: `RuleContext` from `src/rules/context.ts`, `Finding` from `src/types.ts`.
- Produces: `auditSeoSecurity(ctx: RuleContext): Promise<Finding[]>` and `redactSecret(secret: string): string` in `src/rules/seo-security.ts`.

- [ ] **Step 1: Write the failing test `tests/rules/seo-security.test.ts`**
  - Assert all 12 `seo/*` rules: `seo/missing-title`, `seo/title-length` (< 15 or > 65), `seo/missing-description`, `seo/description-length` (< 50 or > 165), `seo/accidental-noindex` (both `<meta name="robots" content="noindex">` and `headers['x-robots-tag']`), `seo/missing-h1`, `seo/multiple-h1`, `seo/missing-viewport`, `seo/missing-lang`, `seo/missing-canonical`, `seo/missing-favicon`, `seo/image-missing-alt` (skipping `alt=""`, aggregating when > 3).
  - **Review Focus #3 pinned test:** Assert `security/leaked-secret` detects `EAA...` (>= 40 chars), `sk_live_...`, `sk-...`, `AKIA...`, `ghp_...` and **never** includes the full secret string in `finding.evidence` or `finding.message` (redacted to `<prefix>****<last4>`).
  - Assert `security/no-https` (`error`) and `security/missing-headers` (`info`) fire in remote mode and not in local mode.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npm test`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/rules/seo-security.ts`**
  - Implement `redactSecret` and all 15 `seo/*` and `security/*` rules.

- [ ] **Step 4: Run test to verify it passes and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/rules/seo-security.ts tests/rules/seo-security.test.ts && git commit -m "feat: implement SEO and security audit rules with secret redaction"`

---

### Task 7: Scoring Engine & Exit Policy

**Files:**
- Create: `src/scoring/score.ts`
- Test: `tests/scoring/score.test.ts`

**Interfaces:**
- Consumes: `CategoryId`, `Severity`, `Grade`, `Finding`, `DetectedPixel`, `CategoryScore`, `PageAuditResult`, `AuditReport`, `FailOnLevel` from `src/types.ts`, `VERSION` from `src/version.ts`.
- Produces in `src/scoring/score.ts`:
  - `CATEGORY_META: Record<CategoryId, { label: string; weight: number }>`
  - `scoreToGrade(score: number): Grade`
  - `scorePage(params: { file: string; url?: string; detectedPixels: DetectedPixel[]; findings: Finding[]; activeCategories: CategoryId[] }): PageAuditResult`
  - `aggregateReport(params: { target: string; sourceType: 'local' | 'remote'; durationMs: number; pages: PageAuditResult[] }): AuditReport`
  - `evaluatePolicy(report: AuditReport, failOn: FailOnLevel, minScore?: number): boolean` (returns `true` if passed, `false` if failed).

- [ ] **Step 1: Write the failing test `tests/scoring/score.test.ts`**
  - Assert per-category penalties (`error = -25`, `warn = -8`, `info = -2`, `pass = 0`) clamped `[0, 100]`.
  - Assert weighted average normalized across `activeCategories` (e.g., when `--only pixels,social` is passed).
  - Assert grade thresholds (`90 -> A`, `89 -> B`, `80 -> B`, `79 -> C`, `70 -> C`, `69 -> D`, `55 -> D`, `54 -> F`).
  - Assert `evaluatePolicy` for `failOn: 'error' | 'warn' | 'none'` and `minScore`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npm test`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/scoring/score.ts`**
  - Implement category weights (`pixels: 25`, `conversion: 20`, `social: 15`, `performance: 20`, `seo-security: 20`) and exact scoring/policy logic.

- [ ] **Step 4: Run test to verify it passes and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/scoring/score.ts tests/scoring/score.test.ts && git commit -m "feat: implement weighted scoring engine and exit policy"`

---

### Task 8: Local & Remote Loaders

**Files:**
- Create: `src/loaders/local.ts`
- Create: `src/loaders/remote.ts`
- Test: `tests/loaders/local.test.ts`
- Test: `tests/loaders/remote.test.ts`

**Interfaces:**
- Consumes: `LoadedPage` from `src/types.ts`, `LocalAssetInfo` and `RemoteProbeInfo` from `src/rules/context.ts`.
- Produces:
  - `src/loaders/local.ts`: `loadLocalTarget(targetPath: string, maxPages?: number): Promise<LoadedPage[]>`, `resolveLocalAsset(baseDir: string, pageFile: string, ref: string): Promise<LocalAssetInfo>`.
  - `src/loaders/remote.ts`: `loadRemoteTarget(targetUrl: string, timeoutMs?: number): Promise<LoadedPage>`, `createRemoteProber(timeoutMs?: number): (url: string) => Promise<RemoteProbeInfo>`.

- [ ] **Step 1: Write failing tests `tests/loaders/local.test.ts` and `tests/loaders/remote.test.ts`**
  - `local.test.ts`:
    - Directory walk ignores `node_modules`/`.git`, sorts `index.html` first, respects `maxPages`.
    - **Review Focus #2 pinned test:** `resolveLocalAsset` strips `?v=2#top`, decodes `hero%20banner.png`, does not crash on malformed `%ZZ`, and returns `{ exists: false }` for `../../etc/passwd` escaping `baseDir`.
  - `remote.test.ts` (using local `node:http` server):
    - **Review Focus #5 pinned tests:**
      - Redirects (`302` -> `/final`) record final `url`, `statusCode: 200`, lowercase `headers`, and `responseTimeMs`.
      - Non-2xx (`404`) and non-HTML (`application/json`) reject with descriptive `Error`.
      - `createRemoteProber` deduplicates repeated URLs, falls back from `HEAD` `405` to `GET` returning `contentLength`, and respects `timeoutMs`.

- [ ] **Step 2: Run tests to verify they fail**
  - Run: `npm test`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/loaders/local.ts` and `src/loaders/remote.ts`**
  - Implement bounded concurrency (`6`) + in-flight promise deduplication map in `createRemoteProber`.

- [ ] **Step 4: Run tests to verify they pass and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/loaders/local.ts src/loaders/remote.ts tests/loaders/local.test.ts tests/loaders/remote.test.ts && git commit -m "feat: add local and remote page loaders with safe asset resolution"`

---

### Task 9: All 5 Reporters

**Files:**
- Create: `src/reporters/terminal.ts`
- Create: `src/reporters/html.ts`
- Create: `src/reporters/markdown.ts`
- Create: `src/reporters/json.ts`
- Create: `src/reporters/sarif.ts`
- Create: `src/reporters/index.ts`
- Test: `tests/reporters/reporters.test.ts`

**Interfaces:**
- Consumes: `AuditReport`, `ReportFormat`, `FormatOptions` from `src/types.ts`.
- Produces: `formatReport(report: AuditReport, format: ReportFormat, options?: FormatOptions): string` in `src/reporters/index.ts` (and per-format renderers).

- [ ] **Step 1: Write the failing test `tests/reporters/reporters.test.ts`**
  - Assert `terminal` renders score/grade/pixels/categories/fixes and strips ANSI codes when `color: false`.
  - Assert `json` parses cleanly back to `AuditReport`.
  - Assert `markdown` includes GFM scorecard table and findings table.
  - Assert `sarif` outputs valid SARIF 2.1.0 (`$schema`, `version: '2.1.0'`, `runs[0].tool.driver.name === 'pixelcheck'`), maps `error`->`error`, `warn`->`warning`, `info`->`note`, and omits `pass` findings.
  - **Review Focus #4 pinned test:** `html` reporter escapes `<script>alert(1)</script>` in `target`, `title`, and `evidence` (`&lt;script&gt;alert(1)&lt;/script&gt;`) and contains zero external `<link href="http` or `<script src="http`.
  - **Review Focus #3 pinned test:** Given a report with redacted secret evidence, none of the 5 formats expose raw secret strings.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npm test`
  - Expected: FAIL.

- [ ] **Step 3: Implement all 5 reporters and `src/reporters/index.ts`**
  - Build `html.ts` as a clean self-contained single-file dashboard (SVG radial gauge, category cards, pixel badges, interactive severity/category filter).

- [ ] **Step 4: Run test to verify it passes and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/reporters/ tests/reporters/reporters.test.ts && git commit -m "feat: add terminal, html, markdown, json, and sarif reporters"`

---

### Task 10: Public Library Engine & CLI

**Files:**
- Create: `src/index.ts`
- Create: `src/cli.ts`
- Test: `tests/cli.test.ts`

**Interfaces:**
- Consumes: loaders, parser, 5 rule modules, scoring engine, `formatReport`, `VERSION`, and all types.
- Produces:
  - `src/index.ts`: `audit(target, options?)`, `auditHtml(html, context?, options?)`, `formatReport`, `VERSION`, and re-exported types.
  - `src/cli.ts`: `#!/usr/bin/env node` executable CLI with `parseArgs(argv: string[])` and `runCli(argv: string[]): Promise<number>`.

- [ ] **Step 1: Write the failing test `tests/cli.test.ts`**
  - Test `auditHtml` and `audit` against a temp HTML fixture and a local `node:http` server.
  - Spawn `node dist/src/cli.js` as a subprocess to verify:
    - Exit code `0` on clean page (`--fail-on error`).
    - Exit code `1` on page with errors, or when `--min-score 95` fails, or `--fail-on warn` fails on warnings.
    - Exit code `2` on missing path, unknown flag, or remote `404` (**Review Focus #5**).
    - `--format json`, `--format sarif`, `--html <out.html>`, `--only pixels`, `--ignore seo/missing-lang`, `-v`, `-h`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npm test`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/index.ts` and `src/cli.ts`**
  - Honor `NO_COLOR` env var alongside `--no-color`.
  - Apply `--only` category filter and `--ignore` rule ID filter before `scorePage`.

- [ ] **Step 4: Run test to verify it passes and commit**
  - Run: `npm test`
  - Expected: PASS.
  - Commit: `git add src/index.ts src/cli.ts tests/cli.test.ts && git commit -m "feat: implement pixelcheck core audit engine and CLI"`

---

### Task 11: Open-Source Packaging, GitHub Action, CI, Fixtures & Bilingual Docs

**Files:**
- Create: `LICENSE`
- Create: `action.yml`
- Create: `.github/workflows/ci.yml`
- Create: `.github/ISSUE_TEMPLATE/bug_report.md`
- Create: `.github/ISSUE_TEMPLATE/feature_request.md`
- Create: `.github/PULL_REQUEST_TEMPLATE.md`
- Create: `fixtures/sample-landing/index.html`
- Create: `README.md`
- Create: `README.pt-BR.md`
- Create: `CONTRIBUTING.md`
- Create: `SECURITY.md`
- Create: `CHANGELOG.md`

**Interfaces:**
- Consumes: compiled CLI (`dist/src/cli.js`) and `dist/src/index.js`.
- Produces: complete open-source repository ready for GitHub publishing, GitHub Actions usage, and `npm pack`.

- [ ] **Step 1: Create `LICENSE` (MIT), `action.yml`, `.github/workflows/ci.yml`, and GitHub templates**
  - `action.yml`: composite action with inputs `target`, `format`, `fail-on`, `min-score`, `check-links`, `ignore`, `only`, `sarif-file` and outputs `score`, `grade`, `sarif-file`.
  - `.github/workflows/ci.yml`: runs `npm ci` + `npm test` + `node dist/src/cli.js fixtures/sample-landing --format json` across Node `20` and `22` on `ubuntu-latest` and `windows-latest`.

- [ ] **Step 2: Create `fixtures/sample-landing/index.html` and bilingual documentation**
  - `fixtures/sample-landing/index.html`: realistic demo landing page intentionally containing a mix of valid tracking + common real-world issues (e.g., duplicate Meta Pixel, unencoded WhatsApp text, relative `og:image`) so anyone running `pixelcheck fixtures/sample-landing` sees an immediate, compelling report.
  - `README.md` (English, global-first): badges, quickstart (`npx pixelcheck`), why `pixelcheck` (zero deps, offline + live), full rule catalog (48 rules), CLI flags, GitHub Action + SARIF example, link to `README.pt-BR.md`.
  - `README.pt-BR.md` (Brazilian Portuguese): full translation for PT-BR devs and traffic managers.
  - `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`.

- [ ] **Step 3: Full End-to-End Verification & Commit**
  - Run: `npm test` (all unit & integration tests pass).
  - Run: `node dist/src/cli.js fixtures/sample-landing --html dist/sample-report.html` (expect exit code `1` due to intentional fixture errors and generated `dist/sample-report.html`).
  - Run: `npm pack --dry-run` (verify tarball includes `dist/src`, `action.yml`, `LICENSE`, `README.md`, `README.pt-BR.md` and excludes `tests/` and `docs/`).
  - Commit: `git add -A && git commit -m "docs: add GitHub Action, CI workflow, fixtures, and bilingual documentation"`
