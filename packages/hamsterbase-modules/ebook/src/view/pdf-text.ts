import type { TextLayer } from '../types.js';

type Box = { x: number; y: number; width: number; height: number };
export function cover(boxes: readonly Box[], start: number, end: number): Box {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (let i = start; i < end; i++) {
    const b = boxes[i];
    x = Math.min(x, b.x);
    y = Math.min(y, b.y);
    right = Math.max(right, b.x + b.width);
    bottom = Math.max(bottom, b.y + b.height);
  }
  return { x, y, width: right - x, height: bottom - y };
}

// Keep metrics local to the reading frame and measure at the exact selection font size.
const measures = new WeakMap<Document, CanvasRenderingContext2D>();
function measureContext(doc: Document) {
  let context = measures.get(doc);
  if (!context) {
    const canvas = doc.createElement('canvas');
    canvas.width = canvas.height = 1;
    context = canvas.getContext('2d') ?? undefined;
    if (context) measures.set(doc, context);
  }
  return context;
}

/** Place short text spans at their actual PDF coordinates. Keep UTF-16 offsets for DOM selections. */
export function appendPdfText(
  el: HTMLElement,
  layer: TextLayer,
  width: number,
  height: number
) {
  const doc = el.ownerDocument,
    context = measureContext(doc),
    frag = doc.createDocumentFragment();
  let lastFont = '';
  let char = 0;
  for (let r = 0; r < layer.runs.length; r++) {
    const run = layer.runs[r];
    // Keep the offset for selection lookup without adding a page-sized box
    // to the range when the selection spans multiple lines.
    const row = doc.createElement('span');
    row.dataset.hbChar = String(char);
    const boxes = run.charBoxes;
    let i = 0;
    const spanAt = (text: string, b: Box) => {
      const span = doc.createElement('span'),
        size = Math.max(1, b.height * height);
      span.textContent = text;
      let css =
        'left:' +
        b.x * 100 +
        '%;top:' +
        b.y * 100 +
        '%;font-size:' +
        size +
        'px';
      if (context && b.width > 0) {
        const font = size + 'px sans-serif';
        if (font !== lastFont) {
          context.font = font;
          lastFont = font;
        }
        const natural = context.measureText(text).width;
        if (natural > 0)
          css += ';transform:scaleX(' + (b.width * width) / natural + ')';
      }
      span.style.cssText = css;
      row.append(span);
    };
    if (boxes?.length === run.text.length) {
      // A group ends at whitespace, a line/column change, or sixteen characters.
      // Keeping entire words in one text node also makes selection and copy work across glyphs.
      let start = 0;
      for (const glyph of run.text) {
        const next = i + glyph.length;
        const b = boxes[i],
          ahead = boxes[next];
        if (
          !ahead ||
          /\s/.test(glyph) ||
          next - start >= 16 ||
          Math.abs(b.y - ahead.y) > Math.max(b.height, ahead.height) ||
          Math.abs(b.x + b.width - ahead.x) > Math.max(0.01, 3 * b.width)
        ) {
          spanAt(run.text.slice(start, next), cover(boxes, start, next));
          start = next;
        }
        i = next;
      }
    } else spanAt(run.text, run);
    frag.append(row);
    char += run.text.length + 1;
  }
  el.append(frag);
}
