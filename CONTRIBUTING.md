# Contributing to pixelcheck

Thank you for your interest in contributing to **pixelcheck**!

## Development Setup

```bash
git clone https://github.com/henriquesDigital/pixelcheck.git
cd pixelcheck
npm install
npm test
```

## Guidelines

- Keep **zero runtime dependencies** (`"dependencies": {}` in `package.json`).
- Follow TDD: write a failing test in `tests/` using `node:test` and `node:assert/strict`, verify it fails, then implement the fix.
- Run `npm run typecheck` and `npm test` before opening a pull request.
- Never log or expose unredacted secrets in tests or reporters.
