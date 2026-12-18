import type { Token } from './xml.js';

// The converter puts running text in sibling paragraphs with the same class.
// Leave headings, explicit styles, language changes and other markup alone.
export function plainParagraph(t: Token | undefined): t is Token {
  return (
    t?.kind === 'start' &&
    t.name === 'p' &&
    !t.empty &&
    Object.keys(t.attrs).every((key) => key === 'class')
  );
}

export function pageContinuation(
  left: Token,
  text: string,
  following: readonly Token[],
  chapterIds: ReadonlySet<string>
) {
  // Ignore only collapsible whitespace between paragraphs, never &nbsp;.
  const i =
    following[0]?.kind === 'text' && /^[\t\n\r ]*$/.test(following[0].value)
      ? 1
      : 0;
  const p = following[i],
    anchor = following[i + 1],
    close = following[i + 2],
    next = following[i + 3];
  if (!plainParagraph(p) || p.attrs.class !== left.attrs.class) return;
  if (
    anchor?.kind !== 'start' ||
    anchor.name !== 'a' ||
    anchor.empty ||
    Object.keys(anchor.attrs).length !== 1 ||
    !/^p\d+$/.test(anchor.attrs.id) ||
    chapterIds.has(anchor.attrs.id) ||
    close?.kind !== 'end' ||
    close.name !== 'a' ||
    next?.kind !== 'text'
  )
    return;

  // Avoid short labels and completed sentences. A capitalised word may be a
  // proper name; only accept it after a clear connector in the previous line.
  const before = text.trim();
  if (before.length < 40) return;
  if (
    (/[a-zA-Z,-]$/.test(before) && /^[a-z]/.test(next.value)) ||
    (/\b(?:of|and)$/i.test(before) && /^[A-Z]/.test(next.value))
  )
    return { paragraph: p, skip: i + 1, space: !/[-\s]$/.test(text) };
}
