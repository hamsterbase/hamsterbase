import { bytes, limit } from '../core/common.js';
export const entities = (s: string) =>
  s.replace(
    /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (full, key: string) => {
      if (key[0] === '#') {
        const n =
          key[1].toLowerCase() === 'x'
            ? parseInt(key.slice(2), 16)
            : Number(key.slice(1));
        return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
          ? String.fromCodePoint(n)
          : '\ufffd';
      }
      return (
        (
          {
            amp: '&',
            lt: '<',
            gt: '>',
            quot: '"',
            apos: "'",
            nbsp: '\u00a0',
          } as Record<string, string>
        )[key] || full
      );
    }
  );
export interface Token {
  kind: 'start' | 'end' | 'text';
  name: string;
  attrs: Record<string, string>;
  value: string;
  rawText?: string;
  offset: number;
  end: number;
  empty?: boolean;
}
const voids = new Set(
  'img image br hr meta link input area col source wbr mbp:pagebreak'.split(' ')
);
export class Lexer {
  private rest = '';
  constructor(
    private offset = 0,
    private byteLength = (s: string) => bytes.encode(s).length,
    private htmlVoids = true,
    private captureRawText = false
  ) {}
  *write(text: string, final = false): Generator<Token> {
    this.rest += text;
    let cursor = 0;
    while (cursor < this.rest.length) {
      const s = this.rest,
        start = cursor;
      let end: number,
        kind: Token['kind'] = 'text',
        skip = false,
        name = '',
        empty = false;
      const attrs: Record<string, string> = Object.create(null);
      if (s[start] !== '<') {
        const tag = s.indexOf('<', start);
        end = tag < 0 ? s.length : tag;
        if (end - start > 2048) {
          end = start + 2048;
          if (
            s.charCodeAt(end - 1) >= 0xd800 &&
            s.charCodeAt(end - 1) <= 0xdbff
          )
            end--;
          const amp = s.lastIndexOf('&', end - 1);
          if (amp > start && end - amp < 16) {
            const semi = s.indexOf(';', amp);
            if (semi >= end || (semi < 0 && !final && tag < 0)) end = amp;
          }
        } else if (!final && tag < 0) break;
      } else if (
        s.startsWith('<!--', start) ||
        s.startsWith('<![CDATA[', start)
      ) {
        const comment = s.startsWith('<!--', start),
          terminator = comment ? '-->' : ']]>';
        const found = s.indexOf(terminator, start + 4);
        if (found < 0 && !final) break;
        end = found < 0 ? s.length : found + 3;
        skip = comment;
      } else {
        let quote = '',
          j = start + 1;
        for (; j < s.length; j++) {
          const c = s[j];
          if (quote) {
            if (c === quote) quote = '';
          } else if (c === '"' || c === "'") quote = c;
          else if (c === '>') break;
        }
        if (j === s.length && !final) break;
        end = Math.min(j + 1, s.length);
        const inside = s.slice(start + 1, j),
          match = /^(\/?)\s*([a-zA-Z][\w:.-]*)/.exec(inside);
        if (match) {
          name = match[2].toLowerCase();
          kind = match[1] ? 'end' : 'start';
          empty = /\/\s*$/.test(inside) || (this.htmlVoids && voids.has(name));
          const attr =
            /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
          attr.lastIndex = match[0].length;
          let a;
          while ((a = attr.exec(inside)))
            attrs[a[1].toLowerCase()] = entities(a[2] ?? a[3] ?? a[4] ?? '');
        } else skip = /^[!?]/.test(inside);
      }
      const raw = s.slice(start, end),
        offset = this.offset;
      this.offset += this.byteLength(raw);
      cursor = end;
      if (!skip)
        yield {
          kind,
          name,
          attrs,
          value:
            kind === 'text'
              ? raw.startsWith('<![CDATA[')
                ? raw.slice(9, -3)
                : entities(raw)
              : '',
          rawText: this.captureRawText && kind === 'text' ? raw : undefined,
          offset,
          end: this.offset,
          empty,
        };
    }
    this.rest = this.rest.slice(cursor);
    limit(this.rest.length <= 256 * 1024, '标记长度超过预算');
  }
}
export interface Xml {
  name: string;
  attrs: Record<string, string>;
  children: Xml[];
  value: string;
}
export function xml(text: string): Xml {
  const root: Xml = { name: '', attrs: {}, children: [], value: '' },
    stack = [root];
  for (const t of new Lexer(0, undefined, false).write(text, true)) {
    const parent = stack[stack.length - 1];
    if (t.kind === 'text') parent.value += t.value;
    else if (t.kind === 'start') {
      const node = {
        name: t.name.split(':').pop()!,
        attrs: t.attrs,
        children: [],
        value: '',
      };
      parent.children.push(node);
      if (!t.empty) stack.push(node);
      limit(stack.length <= 128, 'XML 嵌套过深');
    } else {
      const name = t.name.split(':').pop();
      for (let i = stack.length - 1; i > 0; i--)
        if (stack[i].name === name) {
          stack.length = i;
          break;
        }
    }
  }
  return root;
}
export function nodes(tree: Xml, name: string): Xml[] {
  const result: Xml[] = [];
  function scan(n: Xml) {
    if (n.name === name) result.push(n);
    n.children.forEach(scan);
  }
  scan(tree);
  return result;
}
export const label = (n?: Xml): string =>
  n ? (n.value + n.children.map(label).join('')).trim() : '';
