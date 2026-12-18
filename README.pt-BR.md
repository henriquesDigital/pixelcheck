# pixelcheck

[![CI](https://github.com/henriquesDigital/pixelcheck/actions/workflows/ci.yml/badge.svg)](https://github.com/henriquesDigital/pixelcheck/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**CLI, biblioteca TypeScript e GitHub Action com zero dependências externas para auditar landing pages em menos de 1 segundo.**

> [Read in English (README.md)](./README.md)

Detecte pixels de anúncio quebrados ou duplicados, links de WhatsApp mal formatados, prévia quebrada no WhatsApp/Facebook (`og:image`), imagens pesadas, `noindex` esquecido e vazamento de chaves secretas **antes** de investir em tráfego pago — tanto na pasta local quanto no link publicado.

---

## Por que usar o `pixelcheck`?

- **Zero dependências em runtime:** Node.js puro (`>= 20.0.0`) + TypeScript. Não precisa baixar Chromium/Playwright nem pagar chave de IA.
- **Modo duplo:** audita pastas/arquivos locais (`./dist`, `./index.html`) antes do deploy OU URLs ao vivo (`https://...`).
- **Foco em conversão e tráfego:** detecta Meta Pixel, GA4, GTM, Google Ads, TikTok, LinkedIn, Clarity, Hotjar e Pinterest, além de links `wa.me`, encaminhamento de UTMs e `og:image`.
- **5 formatos de saída:** Terminal, relatório **HTML visual** em arquivo único (`--html`), **Markdown**, **JSON** e **SARIF 2.1.0**.

---

## Uso Rápido

```bash
# Auditar uma pasta ou arquivo HTML local
npx github:henriquesDigital/pixelcheck ./dist

# Auditar uma landing page já publicada
npx github:henriquesDigital/pixelcheck https://seusite.com.br

# Gerar um relatório visual em HTML para abrir no navegador ou enviar ao cliente
npx github:henriquesDigital/pixelcheck ./dist --html relatorio.html

# Testar links externos e falhar se a nota for menor que 85
npx github:henriquesDigital/pixelcheck https://seusite.com.br --check-links --min-score 85
```

---

## Licença

MIT © 2026 [henriquesDigital](https://github.com/henriquesDigital)
