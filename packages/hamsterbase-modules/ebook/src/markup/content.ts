import type { Part, Unit } from '../core/adapter.js';
import type {
  Chapter,
  Diagnostic,
  ResourceRef,
  SourcePoint,
} from '../types.js';
import { check, escaped, limit, offsetOf } from '../core/common.js';
import { hrefPath } from '../container/zip.js';
import { entities, Lexer, type Token } from './xml.js';
import { pageContinuation, plainParagraph } from './printed-pages.js';

const blocks = new Set(
  'p h1 h2 h3 h4 h5 h6 blockquote ul ol li dl dt dd table thead tbody tfoot tr th td pre figure figcaption hr aside div section'.split(
    ' '
  )
);
const inline = new Set(
  'a em strong i b u s sub sup small code br ruby rt rp img span col colgroup'.split(
    ' '
  )
);
const vector = new Set(
  'svg g path rect circle ellipse line polyline polygon text tspan image math mrow mi mn mo mtext msqrt mfrac msup msub msubsup mtable mtr mtd munderover mover munder'.split(
    ' '
  )
);
const banned = new Set(
  'head script style iframe frame object embed form input button textarea select audio video foreignobject template noscript'.split(
    ' '
  )
);
const fixedProperties =
  /^(?:position|(?:min-|max-)?(?:width|height)|top|right|bottom|left|display|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|color|background(?:-color|-image|-size|-position|-repeat)?|font(?:-family|-size|-weight|-style)?|src|line-height|letter-spacing|text-align|text-indent|white-space|writing-mode|direction|vertical-align|transform(?:-origin)?|opacity|overflow|z-index|border(?:-[a-z]+)?)$/;
type ResourceLookup = (path: string) => ResourceRef | undefined;
export function cleanCss(
  css: string,
  base: string,
  resource: ResourceLookup,
  refs: Map<string, ResourceRef>
) {
  const rules: string[] = [];
  for (const match of css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim();
    if (selector !== '@font-face' && !/^[\w.#,\s>:+*~-]+$/.test(selector))
      continue;
    const declarations: string[] = [];
    for (const decl of match[2].split(';')) {
      const colon = decl.indexOf(':'),
        key = decl.slice(0, colon).trim().toLowerCase();
      let value = decl.slice(colon + 1).trim();
      if (
        !fixedProperties.test(key) ||
        // oxlint-disable-next-line no-control-regex
        /[\\@<>{}\u0000-\u001f]|(?:expression|image-set|var|attr|image|paint)\s*\(/i.test(
          value
        )
      )
        continue;
      let valid = true;
      value = value.replace(
        /url\(\s*(['"]?)([^()'"]+)\1\s*\)/gi,
        (_, _q, url: string) => {
          const href = hrefPath(base, url.trim()),
            ref = href && resource(href.href);
          if (!ref) {
            valid = false;
            return '';
          }
          refs.set(ref.id, ref);
          return 'url("hb-res://' + encodeURIComponent(ref.id) + '")';
        }
      );
      if (
        valid &&
        !/url\s*\(/i.test(value.replace(/url\("hb-res:\/\/[^"]+"\)/g, ''))
      )
        declarations.push(key + ':' + value);
    }
    if (declarations.length)
      rules.push(selector + '{' + declarations.join(';') + '}');
  }
  return rules.join('\n');
}
interface ContentOptions {
  link?: (
    url: string
  ) => { kind: 'entry'; href: string; fragment?: string } | undefined;
  unit: Unit;
  input: AsyncIterable<Uint8Array>;
  base: string;
  resource: ResourceLookup;
  encoding?: string;
  byteLength?: (s: string) => number;
  start?: number;
  textWindow?: { start: number; end: number };
  epubChapters?: readonly Chapter[];
  lang?: string;
  dir?: 'ltr' | 'rtl';
  signal?: AbortSignal;
  fixed?: {
    width: number;
    height: number;
    styles: { css: string; base: string }[];
  };
}

// A MOBI record may end inside a character or an entity. Its first byte owns the whole glyph.
function windowText(
  token: Token,
  start: number,
  end: number,
  singleByte: boolean
): string {
  const raw = token.rawText!;
  const cdata = raw.startsWith('<![CDATA[');
  const content = cdata ? raw.slice(9, -3) : raw;
  let offset = token.offset + (cdata ? 9 : 0),
    first = -1,
    last = 0;
  for (let i = 0; i < content.length && offset < end; ) {
    const code = content.codePointAt(i)!;
    const entity =
      !cdata &&
      code === 38 &&
      /^&(?:#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp);/i.exec(
        content.slice(i, i + 32)
      );
    const length = entity ? entity[0].length : code > 0xffff ? 2 : 1;
    if (offset >= start) {
      if (first === -1) first = i;
      last = i + length;
    }
    offset +=
      entity || singleByte
        ? length
        : code < 128
        ? 1
        : code < 2048
        ? 2
        : code < 65536
        ? 3
        : 4;
    i += length;
  }
  const value = first < 0 ? '' : content.slice(first, last);
  return cdata ? value : entities(value);
}
export async function* markupParts(
  options: ContentOptions
): AsyncGenerator<Part> {
  const { unit, base, resource, fixed } = options;
  const window = options.textWindow;
  const decoder = new TextDecoder(options.encoding || 'utf-8', {
    ignoreBOM: true,
  });
  const initial = options.start ?? offsetOf(unit.start);
  const lexer = new Lexer(initial, options.byteLength, true, !!window);
  const point = (offset: number): SourcePoint =>
    unit.start.kind === 'entry'
      ? { kind: 'entry', href: unit.start.href, offset }
      : { kind: 'text', offset };
  const stack: {
    name: string;
    open: string;
    block?: number;
    continued?: boolean;
    alignId?: string;
  }[] = [];
  let suppressed: string[] = [],
    html = '',
    start = initial,
    end = initial,
    count = 0,
    hasContent = false,
    yielded = false;
  let text: {
      offset: number;
      text: string;
      headingLevel?: number;
      continued?: boolean;
    }[] = [],
    refs = new Map<string, ResourceRef>(),
    anchors: Record<string, number> = Object.create(null);
  let diagnostics: Diagnostic[] = [],
    continued = false,
    lang = options.lang,
    dir = options.dir;
  const attr = (key: string, val: string) =>
    ' ' + key + '="' + escaped(val) + '"';
  function flush(): Part {
    const closed =
      html +
      stack
        .slice()
        .reverse()
        .map((n) => '</' + n.name + '>')
        .join('');
    const content = fixed
      ? {
          kind: 'fixed-html' as const,
          html: closed,
          css: fixed.styles
            .map((s) => cleanCss(s.css, s.base, resource, refs))
            .join('\n'),
          viewport: { width: fixed.width, height: fixed.height },
          resources: Array.from(refs.values()),
          diagnostics,
        }
      : {
          kind: 'flow' as const,
          span: { start: point(start), end: point(end) },
          html: closed,
          lang,
          dir,
          resources: Array.from(refs.values()),
          diagnostics,
        };
    const part = {
      start: point(start),
      end: point(end),
      content,
      text: {
        blocks: text.filter((b) => b.text.trim()),
        ...(continued && text[0].text.trim() && { continued: true }),
      },
      anchors,
    };
    const last = text[text.length - 1];
    continued = false;
    text = [];
    refs = new Map();
    anchors = Object.create(null);
    diagnostics = [];
    for (const el of stack) {
      if (
        !fixed &&
        el.name === 'p' &&
        !el.open.includes(' data-hb-continued')
      ) {
        el.open = el.open.replace('<p', '<p data-hb-continued=""');
      }
      el.open = el.open.replace(/ data-hb-id="[^"]*"/, '');
      if (el.block !== undefined) {
        // Reopening a tag alone does not mean the preceding paragraph had
        // text. A split immediately after <p> must not join two paragraphs.
        el.continued ||=
          el.name === 'p' && last?.offset === el.block && !!last.text.trim();
        el.block = end;
        el.open = el.open.replace(/data-hb-o="\d+"/, 'data-hb-o="' + end + '"');
      }
    }
    html = stack.map((n) => n.open).join('');
    count = 0;
    start = end;
    hasContent = false;
    yielded = true;
    return part;
  }
  // Numeric anchors alone are common in ordinary EPUBs. Enable repair only
  // for reflowable chapters that explicitly identify the PDF converter.
  let chapterIds: Set<string> | undefined;
  function* consume(t: Token, inlineContinuation = false): Generator<Part> {
    if (suppressed.length) {
      if (
        options.epubChapters &&
        suppressed.length === 1 &&
        suppressed[0] === 'head' &&
        t.name === 'meta' &&
        t.attrs.name === 'generator' &&
        /^pdftohtml\b/i.test(t.attrs.content) &&
        !chapterIds
      ) {
        chapterIds = new Set();
        for (const { start } of options.epubChapters)
          if (start.kind === 'entry' && start.href === base && start.fragment)
            chapterIds.add(start.fragment);
      }
      if (t.kind === 'end' && t.name === suppressed[suppressed.length - 1])
        suppressed.pop();
      else if (t.kind === 'start' && banned.has(t.name) && !t.empty)
        suppressed.push(t.name);
      limit(suppressed.length < 128, 'HTML 嵌套过深');
      end = t.end;
      return;
    }
    if (t.kind === 'start' && banned.has(t.name)) {
      if (!t.empty) suppressed.push(t.name);
      end = t.end;
      return;
    }
    if (
      !fixed &&
      hasContent &&
      (count >= 12000 || html.length >= 48000 || t.name === 'mbp:pagebreak')
    ) {
      end = t.offset;
      yield flush();
    }
    end = t.end;
    if (t.kind === 'text') {
      if (!t.value) return;
      html += escaped(t.value);
      count += t.value.length;
      hasContent = true;
      const current = stack
        .slice()
        .reverse()
        .find((n) => n.block !== undefined);
      const offset = current?.block ?? start;
      const previous = text[text.length - 1];
      if (!previous && current?.continued) continued = true;
      if (previous?.offset === offset) previous.text += t.value;
      else
        text.push({
          offset,
          text: t.value,
          headingLevel:
            current && /^h[1-6]$/.test(current.name)
              ? Number(current.name[1])
              : undefined,
        });
      return;
    }
    if (t.kind === 'start' && (t.name === 'html' || t.name === 'body')) {
      lang = t.attrs.lang || t.attrs['xml:lang'] || lang;
      if (/^(rtl|ltr)$/.test(t.attrs.dir)) dir = t.attrs.dir as typeof dir;
    }
    let name = t.name;
    if (name === 'mbp:pagebreak') name = 'hr';
    // The reader handles navigation. WebKit consumes activation on SVG anchors
    // even without href, so keep the graphics in a non-navigating group.
    if (name === 'a' && stack.some((n) => n.name === 'svg')) name = 'g';
    if (
      !blocks.has(name) &&
      !inline.has(name) &&
      !vector.has(name) &&
      !(name === 'title' && stack.some((n) => n.name === 'svg'))
    )
      return;
    if (t.kind === 'end') {
      let i = stack.length - 1;
      while (i >= 0 && stack[i].name !== name) i--;
      if (i >= 0) {
        while (stack.length > i) html += '</' + stack.pop()!.name + '>';
      }
      return;
    }
    const a = t.attrs,
      attributes: string[] = [],
      block = blocks.has(name) || inlineContinuation ? t.offset : undefined;
    if (inlineContinuation)
      text.push({ offset: t.offset, text: '', continued: true });
    if (block !== undefined) attributes.push(attr('data-hb-o', String(block)));
    if (a.id || (a.name && name === 'a')) {
      const id = a.id || a.name;
      anchors[id] = t.offset;
      attributes.push(attr('data-hb-id', id));
    }
    for (const key of ['lang', 'dir', 'alt', 'colspan', 'rowspan'])
      if (a[key]) attributes.push(attr(key, a[key]));
    if (name === 'img' || name === 'image' || name === 'svg')
      for (const key of ['aria-label', 'title'])
        if (a[key]) attributes.push(attr(key, a[key]));
    if (a['xml:lang'] && !a.lang) attributes.push(attr('lang', a['xml:lang']));
    if (/^(center|right)$/.test(a.align || ''))
      attributes.push(attr('data-hb-align', a.align));
    if (/^(footnote|noteref|pagebreak)$/.test(a['epub:type'] || ''))
      attributes.push(attr('data-hb-role', a['epub:type']));
    if (t.name === 'a') {
      const href = a.href || a['xlink:href'];
      const filepos =
        a.filepos &&
        /^\d+$/.test(a.filepos) &&
        options.link?.('filepos:' + a.filepos);
      if (filepos) attributes.push(attr('data-hb-href', filepos.href));
      else if (
        href &&
        /^(https?:\/\/|mailto:)/i.test(href) &&
        // oxlint-disable-next-line no-control-regex
        !/[\u0000-\u001f]/.test(href)
      )
        attributes.push(attr('data-hb-ext', href));
      else if (href) {
        const h = options.link?.(href) || hrefPath(base, href);
        if (h)
          attributes.push(
            attr('data-hb-href', h.href + (h.fragment ? '#' + h.fragment : ''))
          );
      }
    }
    if (name === 'img' || name === 'image') {
      const src =
        a.src ||
        a['xlink:href'] ||
        a.href ||
        (a.recindex ? 'resource-' + Number(a.recindex) : '');
      const h = /^kindle:embed:[\da-v]+/i.exec(src);
      const path = h
        ? 'resource-' + parseInt(h[0].slice(13), 32)
        : hrefPath(base, src)?.href;
      const ref = path ? resource(path) : undefined;
      if (ref) {
        attributes.push(attr('data-hb-res', ref.id));
        refs.set(ref.id, ref);
      } else
        diagnostics.push({
          severity: 'warning',
          code: 'missing-image',
          message: '图片缺失或地址不可用',
          target: src,
        });
      for (const [key, out] of [
        ['width', 'data-hb-w'],
        ['height', 'data-hb-h'],
      ])
        if (/^\d+$/.test(a[key])) attributes.push(attr(out, a[key]));
    }
    if (vector.has(name))
      for (const k of [
        'viewbox',
        'd',
        'x',
        'y',
        'x1',
        'x2',
        'y1',
        'y2',
        'cx',
        'cy',
        'r',
        'rx',
        'ry',
        'width',
        'height',
        'points',
        'fill',
        'stroke',
        'stroke-width',
        'transform',
      ]) {
        if (a[k] && /^[\w\s.,#%()+-]+$/.test(a[k]) && !/url/i.test(a[k]))
          attributes.push(attr(k === 'viewbox' ? 'viewBox' : k, a[k]));
      }
    if (fixed) {
      if (a.class) attributes.push(attr('class', a.class));
      if (a.id) attributes.push(attr('id', a.id));
      if (a.style) {
        const rule = cleanCss('x{' + a.style + '}', base, resource, refs);
        if (rule) attributes.push(attr('style', rule.slice(2, -1)));
      }
    }
    const open = '<' + name + attributes.join('') + '>';
    html += open;
    hasContent = true;
    if (!t.empty) {
      stack.push({ name, open, block, continued: inlineContinuation });
      limit(stack.length <= 128, 'HTML 嵌套过深');
    } else if (!['img', 'br', 'hr', 'col'].includes(name))
      html += '</' + name + '>';
  }
  // pdftohtml can split a sentence at every printed page. Look ahead only as
  // far as </p> whitespace <p> <a id="p…"> </a> text, even across ZIP chunks.
  const pending: Token[] = [];
  let plain: Token | undefined;
  function* pdfParagraphs(token?: Token): Generator<Part> {
    if (token) pending.push(token);
    while (pending.length && (!token || pending.length >= 6)) {
      const t = pending.shift()!;
      if (t.kind === 'end' && t.name === 'p' && plain) {
        const prev = text[text.length - 1];
        const join =
          prev?.offset === plain.offset &&
          pageContinuation(plain, prev.text, pending, chapterIds!);
        if (join) {
          if (join.space) {
            html += ' ';
            prev.text += ' ';
            count++;
          }
          // Keep the second paragraph's source offset and its page anchor
          // inline. Its closing </p> closes both the span and the original p.
          pending.splice(0, join.skip);
          plain = undefined;
          yield* consume({ ...join.paragraph, name: 'span' }, true);
          continue;
        }
      }
      if (t.kind !== 'text')
        plain =
          !stack.length &&
          !suppressed.length &&
          /^(en|eng)(?:[-_]|$)/i.test(lang || '') &&
          plainParagraph(t)
            ? t
            : undefined;
      yield* consume(t);
    }
  }
  let inside = !window;
  function beginWindow() {
    if (inside || !window) return;
    end = window.start;
    flush();
    yielded = false;
    inside = true;
  }
  function* accept(token: Token): Generator<Part> {
    if (!window) {
      if (chapterIds) yield* pdfParagraphs(token);
      else yield* consume(token);
      return;
    }
    if (token.offset < window.start) {
      // Replay enclosing tags and the text prefix of a paragraph split
      // inside its first token, without emitting the previous record.
      const split = token.kind === 'text' && token.end > window.start;
      const previous = split
        ? {
            ...token,
            end: window.start,
            value: windowText(
              token,
              token.offset,
              window.start,
              options.encoding === 'windows-1252'
            ),
          }
        : token;
      for (const _ of consume(previous)) {
        /* Discard content owned by previous records. */
      }
      if (!split) return;
    }
    beginWindow();
    if (token.offset >= window.end) return;
    if (
      token.kind === 'text' &&
      (token.offset < window.start || token.end > window.end)
    )
      token = {
        ...token,
        value: windowText(
          token,
          window.start,
          window.end,
          options.encoding === 'windows-1252'
        ),
      };
    yield* consume(token);
  }
  let exhausted = true;
  chunks: for await (const chunk of options.input) {
    check(options.signal);
    for (const t of lexer.write(decoder.decode(chunk, { stream: true }))) {
      yield* accept(t);
      if (window && t.end >= window.end) {
        exhausted = false;
        break chunks;
      }
    }
    if (fixed) limit(html.length <= 4 * 1024 * 1024, '固定版式页面超过预算');
  }
  if (exhausted)
    for (const t of lexer.write(decoder.decode(), true)) yield* accept(t);
  if (chapterIds) yield* pdfParagraphs();
  beginWindow();
  if (window) end = window.end;
  if (hasContent || !yielded) yield flush();
}
