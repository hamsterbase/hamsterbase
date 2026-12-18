import type { OpenOptions, SourcePoint, TxtOptions } from '../types.js';
import type { Adapter, Part, Unit } from '../core/adapter.js';
import {
  check,
  escaped,
  flow,
  KiB,
  meta,
  offsetOf,
  RangeReader,
  EbookError,
} from '../core/common.js';

function encodingOf(sample: Uint8Array, forced?: string) {
  if (forced) {
    try {
      return new TextDecoder(forced).encoding;
    } catch {
      throw new EbookError('unsupported', '未知文本编码 ' + forced);
    }
  }
  if (sample[0] === 255 && sample[1] === 254) return 'utf-16le';
  if (sample[0] === 254 && sample[1] === 255) return 'utf-16be';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(sample, { stream: true });
    return 'utf-8';
  } catch {
    /* Try legacy encodings. */
  }
  const scores = ['gb18030', 'big5', 'shift_jis'].map((encoding) => {
    const decoded = new TextDecoder(encoding).decode(sample, { stream: true });
    let score = 0;
    for (const char of decoded) {
      if (char === '\ufffd' || /[\u0080-\u009f\ue000-\uf8ff]/.test(char))
        score -= 12;
      else if (
        /[的一是在了有人这中大为上个国們這個來說書與後會麼時為國]/.test(char)
      )
        score += 3;
      else if (/[ぁ-んァ-ヶ]/.test(char)) score += 2;
      else if (/[｡-ﾟ]/.test(char)) score--;
    }
    return { encoding, score };
  });
  return scores.sort((a, b) => b.score - a.score)[0].encoding;
}
const chapter = [
  '^第[零〇一二三四五六七八九十百千万两兩0-9０-９]+[章回节節篇部]',
  '^(?:chapter|part)\\s+(?:\\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\\b',
];
const volume = [
  '^第[零〇一二三四五六七八九十百千万两兩0-9０-９]+卷',
  '^(?:volume|book)\\s+(?:\\d+|[ivxlcdm]+)\\b',
];
function patterns(user: TxtOptions | undefined) {
  try {
    return [
      user?.volumePatterns || volume,
      user?.chapterPatterns || chapter,
    ].map((set) => set.map((s) => new RegExp(s, 'iu')));
  } catch {
    throw new EbookError('unsupported', '章节正则无效');
  }
}
export async function openTxt(
  reader: RangeReader,
  options: OpenOptions,
  signal?: AbortSignal
): Promise<Adapter> {
  const encoding = encodingOf(
    await reader.read(0, Math.min(reader.size, 8192), signal),
    options.txt?.encoding
  );
  const wide = encoding.startsWith('utf-16'),
    step = wide ? 2 : 1,
    big = encoding === 'utf-16be';
  const unitBytes = 32 * KiB,
    rules = patterns(options.txt);
  const source = (offset: number): SourcePoint => ({ kind: 'text', offset });
  const units: Unit[] = Array.from(
    { length: Math.ceil(reader.size / unitBytes) },
    (_, i) => ({
      id: 't@' + i * unitBytes,
      start: source(i * unitBytes),
      size: Math.min(unitBytes, reader.size - i * unitBytes),
    })
  );
  const charAt = (data: Uint8Array, i: number) =>
    wide
      ? big
        ? data[i] * 256 + data[i + 1]
        : data[i] + 256 * data[i + 1]
      : data[i];
  async function boundary(n: number, look: Uint8Array, signal?: AbortSignal) {
    if (!n || n >= reader.size) return Math.min(reader.size, n);
    for (let i = 0; i + step <= look.length; i += step) {
      const ch = charAt(look, i);
      if (ch === 10) return n + i + step;
      if (ch === 13)
        return n + i + step + (charAt(look, i + step) === 10 ? step : 0);
    }
    if (wide) {
      const ch = charAt(look, 0);
      return n + (ch >= 0xdc00 && ch <= 0xdfff ? 2 : 0);
    }
    if (encoding === 'utf-8') {
      let i = 0;
      while (i < look.length && (look[i] & 192) === 128) i++;
      return n + i;
    }
    // Decode from a preceding character boundary to avoid splitting a legacy multibyte sequence.
    let start = n;
    while (start > 0) {
      const p = Math.max(0, start - 4096),
        prev = await reader.read(p, start - p, signal);
      let i = prev.length - 1;
      while (i >= 0 && prev[i] >= 64) i--;
      if (i >= 0) {
        start = p + i + 1;
        break;
      }
      start = p;
    }
    let p = start;
    while (p < n) {
      const raw = await reader.read(p, Math.min(8192, reader.size - p), signal);
      let i = 0;
      while (i < raw.length - 3 && p + i < n) {
        const c = raw[i];
        i +=
          encoding === 'shift_jis'
            ? (c >= 129 && c <= 159) || (c >= 224 && c <= 252)
              ? 2
              : 1
            : c < 128
            ? 1
            : encoding === 'gb18030' && raw[i + 1] >= 48 && raw[i + 1] <= 57
            ? 4
            : 2;
      }
      if (!i) return n;
      p += i;
    }
    return p;
  }
  let nextUnit = -1;
  return {
    format: 'txt',
    metadata: meta(options.fileName?.replace(/\.[^.]+$/, '') || 'TXT'),
    rendition: flow,
    toc: [],
    chapters: [],
    units,
    async *parts(unit, signal) {
      // Read the body and both boundary probes together. A sequential scan
      // can reuse the same window for three units, including the last probe.
      const nominal = offsetOf(unit.start);
      const probe = 4 * KiB;
      const data = await reader.read(
        nominal,
        Math.min(unit.size + probe, reader.size - nominal),
        signal,
        nominal === nextUnit ? 3 * unitBytes + probe : 0
      );
      const nominalEnd = nominal + unit.size;
      nextUnit = nominalEnd;
      const start = await boundary(nominal, data.subarray(0, probe), signal);
      const end = await boundary(nominalEnd, data.subarray(unit.size), signal);
      const raw = data.subarray(start - nominal, end - nominal),
        decode = new TextDecoder(encoding);
      // With no line break in the probe a very long paragraph was split at
      // a character boundary. An exact unit boundary can also follow a newline.
      const previous = !start
        ? 10
        : start > nominal
        ? charAt(data, start - nominal - step)
        : charAt(await reader.read(start - step, step, signal), 0);
      const continued = previous !== 10 && previous !== 13;
      let rows: { offset: number; text: string; tag: string; depth: number }[] =
          [],
        sectionStart = start,
        chars = 0;
      const flush = (stop: number): Part => {
        const span = { start: source(sectionStart), end: source(stop) };
        const blocks = rows.map(({ offset, text, depth }) => ({
          offset,
          text,
          headingLevel: depth || undefined,
        }));
        const continuation = continued && blocks[0]?.offset === start;
        const html = rows
          .map(
            (r) =>
              '<' +
              r.tag +
              (continuation && r.offset === start
                ? ' data-hb-continued=""'
                : '') +
              ' data-hb-o="' +
              r.offset +
              '">' +
              escaped(r.text) +
              '</' +
              r.tag +
              '>'
          )
          .join('');
        const headings = rows
          .filter((r) => r.depth)
          .map(({ offset, text, depth }) => ({ offset, title: text, depth }));
        rows = [];
        chars = 0;
        sectionStart = stop;
        return {
          ...span,
          content: { kind: 'flow', span, html, resources: [], diagnostics: [] },
          text: {
            blocks,
            ...(continuation && { continued: true }),
          },
          headings,
        };
      };
      let previousLength = 0,
        hard = false;
      for (let i = 0; i < raw.length; ) {
        check(signal);
        const lineStart = i;
        while (i + step <= raw.length && ![10, 13].includes(charAt(raw, i)))
          i += step;
        const line = decode.decode(raw.subarray(lineStart, i));
        const newline = charAt(raw, i);
        i = Math.min(
          raw.length,
          i + step + (newline === 13 && charAt(raw, i + step) === 10 ? step : 0)
        );
        const title = line.trim(),
          depth =
            title.length <= 100
              ? rules.findIndex((set) => set.some((r) => r.test(title))) + 1
              : 0;
        if ((depth || chars > 10000) && rows.length)
          yield flush(start + lineStart);
        if (title) {
          const last = rows[rows.length - 1];
          if (
            !depth &&
            last?.tag === 'p' &&
            options.txt?.unwrapHardLines !== false &&
            (hard || options.txt?.unwrapHardLines === true) &&
            previousLength > 20 &&
            !/^[\s　]/.test(line)
          ) {
            last.text +=
              (/[\w,]$/.test(last.text) && /^\w/.test(line) ? ' ' : '') + line;
          } else
            rows.push({
              offset: start + lineStart,
              text: line,
              tag: depth ? 'h' + depth : 'p',
              depth,
            });
          hard =
            previousLength >= 28 &&
            Math.abs(title.length - previousLength) <= 4;
          chars += line.length;
        } else hard = false;
        previousLength = title.length;
      }
      yield flush(end);
    },
  };
}
