import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml, decodeHtmlEntities } from '../../src/parser/html.js';

test('decodeHtmlEntities decodes named, decimal, and hex entities', () => {
  assert.equal(
    decodeHtmlEntities('Caf&eacute; &amp; P&atilde;o &lt;10&gt; &quot;ok&quot; &#39;hi&#39; &#65; &#x42;'),
    'Caf&eacute; & P&atilde;o <10> "ok" \'hi\' A B'
  );
  assert.equal(decodeHtmlEntities('hello&nbsp;world'), 'hello\u00a0world');
});

test('parseHtml extracts document elements, attributes, head/body scripts, forms, and skips comments with accurate 1-based line numbers', () => {
  const html = [
    '<!DOCTYPE html>',
    '<html lang="pt-BR">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <title>Landing &amp; Oferta</title>',
    '  <!--',
    '    <script>fbq(\'init\', \'999999999\');</script>',
    '    <meta name="robots" content="noindex">',
    '  -->',
    '  <meta property="og:title" content="Oferta Especial">',
    '  <link rel="canonical" href="https://example.com/">',
    '  <script src="https://cdn.example.com/app.js" async></script>',
    '  <script>fbq("init", "123456789012345");</script>',
    '</head>',
    '<body>',
    '  <h1>Compre <span>Agora</span></h1>',
    '  <h2>Beneficios</h2>',
    '  <img src="/hero.jpg" alt="Hero &amp; Banner" width="800" height="600" loading="lazy">',
    '  <a href="https://wa.me/5511999998888" onclick="track()" data-bs-toggle="modal">Fale Conosco</a>',
    '  <form action="/submit" method="post" onsubmit="return ok()">',
    '    <input type="hidden" name="utm_source" value="meta">',
    '    <input type="text" name="email">',
    '  </form>',
    '  <noscript><img src="https://www.facebook.com/tr?id=123456789012345&ev=PageView"></noscript>',
    '</body>',
    '</html>',
  ].join('\n');

  const doc = parseHtml(html);

  assert.equal(doc.htmlLang, 'pt-BR');
  assert.equal(doc.title, 'Landing & Oferta');
  assert.equal(doc.titleLine, 5);

  // Commented-out noindex meta MUST be ignored; real metas keep exact line numbers
  assert.equal(doc.metas.length, 2);
  assert.equal(doc.metas[0].charset, 'utf-8');
  assert.equal(doc.metas[0].line, 4);
  assert.equal(doc.metas[1].property, 'og:title');
  assert.equal(doc.metas[1].content, 'Oferta Especial');
  assert.equal(doc.metas[1].line, 10);

  assert.equal(doc.links.length, 1);
  assert.equal(doc.links[0].rel, 'canonical');
  assert.equal(doc.links[0].line, 11);

  // Commented-out fbq script MUST be ignored
  assert.equal(doc.scripts.length, 2);
  assert.equal(doc.scripts[0].inHead, true);
  assert.equal(doc.scripts[0].async, true);
  assert.equal(doc.scripts[0].defer, false);
  assert.equal(doc.scripts[0].src, 'https://cdn.example.com/app.js');
  assert.equal(doc.scripts[0].line, 12);
  assert.equal(doc.scripts[1].inHead, true);
  assert.match(doc.scripts[1].inline, /123456789012345/);
  assert.equal(doc.scripts[1].line, 13);

  assert.equal(doc.headings.length, 2);
  assert.equal(doc.headings[0].level, 1);
  assert.equal(doc.headings[0].text, 'Compre Agora');
  assert.equal(doc.headings[0].line, 16);

  assert.equal(doc.images.length, 1);
  assert.equal(doc.images[0].src, '/hero.jpg');
  assert.equal(doc.images[0].alt, 'Hero & Banner');
  assert.equal(doc.images[0].width, '800');
  assert.equal(doc.images[0].height, '600');
  assert.equal(doc.images[0].loading, 'lazy');
  assert.equal(doc.images[0].line, 18);

  assert.equal(doc.anchors.length, 1);
  assert.equal(doc.anchors[0].href, 'https://wa.me/5511999998888');
  assert.equal(doc.anchors[0].hasClickHandler, true);
  assert.equal(doc.anchors[0].hasDataToggle, true);
  assert.equal(doc.anchors[0].text, 'Fale Conosco');
  assert.equal(doc.anchors[0].line, 19);

  assert.equal(doc.forms.length, 1);
  assert.equal(doc.forms[0].action, '/submit');
  assert.equal(doc.forms[0].method, 'post');
  assert.equal(doc.forms[0].hasSubmitHandler, true);
  assert.deepEqual(doc.forms[0].hiddenInputNames, ['utm_source']);
  assert.equal(doc.forms[0].line, 20);

  assert.equal(doc.noscripts.length, 1);
  assert.match(doc.noscripts[0].content, /facebook\.com\/tr/);
  assert.equal(doc.noscripts[0].line, 24);
});

test('decodeHtmlEntities ignores out-of-range numeric entities without throwing RangeError', () => {
  assert.equal(decodeHtmlEntities('&#9999999; &#x110000; &#65;'), '&#9999999; &#x110000; A');
});

test('parseHtml does not abort on literal < paired with apostrophe in body text', () => {
  const html = `<html><body>
    <p>It's < 100 and don't worry</p>
    <meta name="robots" content="noindex">
    <h1>Still Parsed</h1>
  </body></html>`;

  const doc = parseHtml(html);
  assert.equal(doc.metas.length, 1);
  assert.equal(doc.metas[0].name, 'robots');
  assert.equal(doc.headings.length, 1);
  assert.equal(doc.headings[0].text, 'Still Parsed');
});
