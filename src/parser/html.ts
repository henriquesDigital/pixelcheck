import type {
  ParsedAnchor,
  ParsedDocument,
  ParsedForm,
  ParsedHeading,
  ParsedImage,
  ParsedLink,
  ParsedMeta,
  ParsedScript,
} from '../types.js';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  nbsp: '\u00a0',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_ENTITIES) {
      return NAMED_ENTITIES[lower];
    }
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return match;
  });
}

function countNewlines(str: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) === 10) count++;
  }
  return count;
}

function stripTagsAndNormalize(raw: string): string {
  const withoutTags = raw.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

function parseAttributes(attrSource: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = attrSource.length;

  while (i < len) {
    while (i < len && /\s/.test(attrSource[i])) i++;
    if (i >= len || attrSource[i] === '/') {
      i++;
      continue;
    }

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(attrSource[i])) i++;
    const name = attrSource.slice(nameStart, i).toLowerCase();
    if (!name) {
      i++;
      continue;
    }

    while (i < len && /\s/.test(attrSource[i])) i++;
    if (i < len && attrSource[i] === '=') {
      i++;
      while (i < len && /\s/.test(attrSource[i])) i++;
      if (i < len && (attrSource[i] === '"' || attrSource[i] === "'")) {
        const quote = attrSource[i++];
        const valStart = i;
        while (i < len && attrSource[i] !== quote) i++;
        attrs[name] = decodeHtmlEntities(attrSource.slice(valStart, i));
        if (i < len && attrSource[i] === quote) i++;
      } else {
        const valStart = i;
        while (i < len && !/[\s>]/.test(attrSource[i])) i++;
        attrs[name] = decodeHtmlEntities(attrSource.slice(valStart, i));
      }
    } else {
      attrs[name] = '';
    }
  }

  return attrs;
}

function findTagEnd(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function findClosingTag(html: string, from: number, tagName: string): { endContent: number; afterClose: number } | null {
  const needle = `</${tagName}`;
  const lower = html.toLowerCase();
  let pos = from;
  while (pos < html.length) {
    const idx = lower.indexOf(needle, pos);
    if (idx === -1) return null;
    const afterName = idx + needle.length;
    if (afterName < html.length && /[\s>]/.test(html[afterName])) {
      const closeGt = html.indexOf('>', afterName);
      if (closeGt !== -1) {
        return { endContent: idx, afterClose: closeGt + 1 };
      }
    }
    pos = afterName;
  }
  return null;
}

export function parseHtml(html: string): ParsedDocument {
  const metas: ParsedMeta[] = [];
  const links: ParsedLink[] = [];
  const anchors: ParsedAnchor[] = [];
  const images: ParsedImage[] = [];
  const headings: ParsedHeading[] = [];
  const scripts: ParsedScript[] = [];
  const noscripts: Array<{ content: string; line: number }> = [];
  const forms: ParsedForm[] = [];

  let htmlLang: string | undefined;
  let title: string | undefined;
  let titleLine: number | undefined;
  let inHead = false;
  let activeForm: ParsedForm | null = null;

  let i = 0;
  let line = 1;
  const len = html.length;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      break;
    }

    line += countNewlines(html.slice(i, lt));

    // HTML comment
    if (html.startsWith('<!--', lt)) {
      const endComment = html.indexOf('-->', lt + 4);
      if (endComment === -1) {
        break;
      }
      line += countNewlines(html.slice(lt, endComment + 3));
      i = endComment + 3;
      continue;
    }

    // Doctype or processing instruction
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) break;
      line += countNewlines(html.slice(lt, gt + 1));
      i = gt + 1;
      continue;
    }

    // Only parse '<' as an HTML tag when followed by ASCII letter or '/'
    const nextChar = html[lt + 1];
    if (!nextChar || !/[a-zA-Z/]/.test(nextChar)) {
      i = lt + 1;
      continue;
    }

    const gt = findTagEnd(html, lt + 1);
    if (gt === -1) break;

    const rawTag = html.slice(lt + 1, gt);
    const tagLine = line;
    line += countNewlines(rawTag);
    i = gt + 1;

    const trimmed = rawTag.trim();
    if (!trimmed) continue;

    const isClosing = trimmed.startsWith('/');
    const tagBody = isClosing ? trimmed.slice(1).trim() : trimmed;
    const spaceIdx = tagBody.search(/[\s/]/);
    const tagName = (spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx)).toLowerCase();
    const attrPart = spaceIdx === -1 ? '' : tagBody.slice(spaceIdx);

    if (isClosing) {
      if (tagName === 'head') inHead = false;
      if (tagName === 'form') activeForm = null;
      continue;
    }

    const isSelfClosing = trimmed.endsWith('/');
    const attrs = parseAttributes(attrPart);

    if (tagName === 'html') {
      if (attrs.lang !== undefined && htmlLang === undefined) {
        htmlLang = attrs.lang.trim();
      }
      continue;
    }

    if (tagName === 'head') {
      inHead = true;
      continue;
    }

    if (tagName === 'body') {
      inHead = false;
      continue;
    }

    if (tagName === 'meta') {
      metas.push({
        name: attrs.name,
        property: attrs.property,
        httpEquiv: attrs['http-equiv'],
        content: attrs.content,
        charset: attrs.charset,
        line: tagLine,
      });
      continue;
    }

    if (tagName === 'link') {
      links.push({
        rel: attrs.rel,
        href: attrs.href,
        type: attrs.type,
        line: tagLine,
      });
      continue;
    }

    if (tagName === 'img') {
      images.push({
        src: attrs.src,
        alt: attrs.alt,
        width: attrs.width,
        height: attrs.height,
        loading: attrs.loading,
        line: tagLine,
      });
      continue;
    }

    if (tagName === 'input' && activeForm) {
      const inputType = (attrs.type ?? 'text').toLowerCase();
      if (inputType === 'hidden' && attrs.name) {
        activeForm.hiddenInputNames.push(attrs.name);
      }
      continue;
    }

    if (tagName === 'form') {
      const hasSubmitHandler =
        'onsubmit' in attrs ||
        '@submit' in attrs ||
        'v-on:submit' in attrs ||
        'ng-submit' in attrs ||
        'hx-post' in attrs ||
        'hx-get' in attrs ||
        'x-on:submit' in attrs ||
        'wire:submit' in attrs;
      const form: ParsedForm = {
        action: attrs.action,
        method: attrs.method,
        hiddenInputNames: [],
        hasSubmitHandler,
        line: tagLine,
      };
      forms.push(form);
      if (!isSelfClosing) {
        activeForm = form;
      }
      continue;
    }

    if (tagName === 'script') {
      let inline = '';
      if (!isSelfClosing) {
        const closed = findClosingTag(html, i, 'script');
        if (closed) {
          inline = html.slice(i, closed.endContent);
          line += countNewlines(html.slice(i, closed.afterClose));
          i = closed.afterClose;
        }
      }
      scripts.push({
        src: attrs.src,
        type: attrs.type,
        async: 'async' in attrs,
        defer: 'defer' in attrs,
        inHead,
        inline,
        line: tagLine,
      });
      continue;
    }

    if (tagName === 'style') {
      if (!isSelfClosing) {
        const closed = findClosingTag(html, i, 'style');
        if (closed) {
          line += countNewlines(html.slice(i, closed.afterClose));
          i = closed.afterClose;
        }
      }
      continue;
    }

    if (tagName === 'noscript') {
      let content = '';
      if (!isSelfClosing) {
        const closed = findClosingTag(html, i, 'noscript');
        if (closed) {
          content = html.slice(i, closed.endContent);
          line += countNewlines(html.slice(i, closed.afterClose));
          i = closed.afterClose;
        }
      }
      noscripts.push({ content, line: tagLine });
      continue;
    }

    if (tagName === 'title') {
      let rawTitle = '';
      if (!isSelfClosing) {
        const closed = findClosingTag(html, i, 'title');
        if (closed) {
          rawTitle = html.slice(i, closed.endContent);
          line += countNewlines(html.slice(i, closed.afterClose));
          i = closed.afterClose;
        }
      }
      if (title === undefined) {
        title = stripTagsAndNormalize(rawTitle);
        titleLine = tagLine;
      }
      continue;
    }

    if (tagName === 'a') {
      let text = '';
      if (!isSelfClosing) {
        const closed = findClosingTag(html, i, 'a');
        if (closed) {
          text = stripTagsAndNormalize(html.slice(i, closed.endContent));
          // Do not skip <a> children for <img> scanning if an <img> is inside <a>!
          // Only extract text without advancing past inner elements.
        }
      }
      const hasClickHandler =
        'onclick' in attrs ||
        '@click' in attrs ||
        'v-on:click' in attrs ||
        'ng-click' in attrs ||
        'x-on:click' in attrs;
      const hasDataToggle =
        'data-toggle' in attrs ||
        'data-bs-toggle' in attrs ||
        'data-modal' in attrs ||
        'data-target' in attrs ||
        'data-bs-target' in attrs;
      anchors.push({
        href: attrs.href,
        target: attrs.target,
        rel: attrs.rel,
        text,
        hasClickHandler,
        hasDataToggle,
        line: tagLine,
      });
      continue;
    }

    if (/^h[1-6]$/.test(tagName)) {
      const level = Number.parseInt(tagName[1], 10) as 1 | 2 | 3 | 4 | 5 | 6;
      let text = '';
      if (!isSelfClosing) {
        const closed = findClosingTag(html, i, tagName);
        if (closed) {
          text = stripTagsAndNormalize(html.slice(i, closed.endContent));
        }
      }
      headings.push({
        level,
        text,
        line: tagLine,
      });
      continue;
    }
  }

  return {
    htmlLang,
    title,
    titleLine,
    metas,
    links,
    anchors,
    images,
    headings,
    scripts,
    noscripts,
    forms,
  };
}
