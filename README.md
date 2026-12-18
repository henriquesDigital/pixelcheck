# pixelcheck

[![CI](https://github.com/henriquesDigital/pixelcheck/actions/workflows/ci.yml/badge.svg)](https://github.com/henriquesDigital/pixelcheck/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**Zero-dependency, sub-second CLI, TypeScript library, and GitHub Action for auditing landing pages.**

> [Leia em Português (README.pt-BR.md)](./README.pt-BR.md)

Catch broken ad tracking pixels, malformed WhatsApp conversion links, broken WhatsApp/Facebook link previews (`og:image`), heavy assets, accidental `noindex` tags, and leaked secrets **before** you spend ad budget — offline on local builds or online against live URLs.

---

## Why `pixelcheck`?

- **Zero runtime dependencies:** Pure Node.js (`>= 20.0.0`) + TypeScript. No Chromium/Playwright download, no paid AI API keys.
- **Dual-mode auditing:** Run locally on `./dist` or `./index.html` before deploy, OR run against a live `https://...` URL.
- **Built for paid-traffic & conversion teams:** Detects Meta Pixel, GA4, GTM, Google Ads, TikTok, LinkedIn, Clarity, Hotjar, and Pinterest, plus WhatsApp `wa.me` formatting, UTM forwarding, and `og:image` crawler pitfalls.
- **5 output formats:** Terminal, standalone visual **HTML** dashboard (`--html`), **Markdown** for PRs, **JSON**, and **SARIF 2.1.0** for GitHub Code Scanning.

---

## Quickstart

```bash
# Audit a local build folder or HTML file
npx github:henriquesDigital/pixelcheck ./dist

# Audit a live landing page URL
npx github:henriquesDigital/pixelcheck https://yourdomain.com

# Generate a standalone visual HTML report
npx github:henriquesDigital/pixelcheck ./dist --html report.html

# Probe outbound links & fail CI if score < 85
npx github:henriquesDigital/pixelcheck https://yourdomain.com --check-links --min-score 85
```

---

## CLI Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--format <terminal\|md\|json\|sarif>` | `terminal` | Output format written to stdout (or `--output`) |
| `--html <path>` | — | Write a self-contained single-file HTML visual report |
| `-o, --output <path>` | — | Write primary output to a file instead of stdout |
| `--check-links` | `false` | Probe outbound `http(s)` links (`HEAD` with `GET` fallback) |
| `--timeout <ms>` | `5000` | HTTP request timeout for remote fetch & link probes |
| `--fail-on <error\|warn\|none>` | `error` | Minimum severity that causes exit code `1` |
| `--min-score <0-100>` | — | Fail with exit code `1` if overall score is below value |
| `--ignore <ruleIds>` | — | Comma-separated rule IDs to suppress before scoring |
| `--only <categories>` | — | Run only `pixels,conversion,social,performance,seo-security` |
| `--max-pages <n>` | `20` | Max HTML files to scan in a local directory |
| `--no-color` | `false` | Disable ANSI colors (also honors `NO_COLOR`) |

**Exit Codes:** `0` passed | `1` failed `--fail-on` / `--min-score` policy | `2` invalid CLI usage or target load error.

---

## Audit Categories & Rules (48 Rules)

1. **Pixels & Tracking (`pixels`, weight 25):** `pixels/detected-summary`, `pixels/no-tracking-detected`, `pixels/placeholder-id`, `pixels/duplicate-init`, `pixels/multiple-gtm-containers`, `pixels/meta-missing-pageview`, `pixels/meta-missing-noscript`, `pixels/ga4-and-gtm-overlap`, `pixels/consent-mode-missing`.
2. **Conversion & Links (`conversion`, weight 20):** `conversion/whatsapp-invalid-phone`, `conversion/whatsapp-unencoded-text`, `conversion/dead-anchor`, `conversion/broken-local-asset`, `conversion/broken-remote-link`, `conversion/mixed-content`, `conversion/form-missing-action`, `conversion/utm-preservation-hint`.
3. **Social & WhatsApp Previews (`social`, weight 15):** `social/missing-og-title`, `social/missing-og-description`, `social/missing-og-image`, `social/og-image-relative`, `social/og-image-http`, `social/og-image-format`, `social/og-image-too-large`, `social/missing-og-url`, `social/missing-twitter-card`.
4. **Performance & Asset Weight (`performance`, weight 20):** `perf/image-too-large`, `perf/unoptimized-image-format`, `perf/image-missing-dimensions`, `perf/image-missing-lazy`, `perf/render-blocking-script`, `perf/html-too-large`, `perf/inline-base64-bloat`.
5. **SEO & Basic Security (`seo-security`, weight 20):** `seo/missing-title`, `seo/title-length`, `seo/missing-description`, `seo/description-length`, `seo/accidental-noindex`, `seo/missing-h1`, `seo/multiple-h1`, `seo/missing-viewport`, `seo/missing-lang`, `seo/missing-canonical`, `seo/missing-favicon`, `seo/image-missing-alt`, `security/leaked-secret` (always redacted), `security/no-https`, `security/missing-headers`.

---

## GitHub Action + SARIF Integration

```yaml
name: Landing Page Audit
on: [push, pull_request]

jobs:
  pixelcheck:
    runs-on: ubuntu-latest
    permissions:
      security-events: write
    steps:
      - uses: actions/checkout@v4
      - uses: henriquesDigital/pixelcheck@v1
        with:
          target: ./dist
          fail-on: error
          min-score: '80'
          sarif-file: pixelcheck.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: pixelcheck.sarif
```

---

## Programmatic API

```ts
import { audit, auditHtml, formatReport } from 'pixelcheck';

const report = await audit('./dist', { checkLinks: false });
console.log(report.score, report.grade);
console.log(formatReport(report, 'md'));
```

---

## License

MIT © 2026 [henriquesDigital](https://github.com/henriquesDigital)
