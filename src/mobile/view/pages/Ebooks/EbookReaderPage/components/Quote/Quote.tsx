import { type Pen } from '../../ebookPen';

export function Quote({ text, pen }: { text: string; pen: Pen }) {
  return (
    <mark
      className="m-annotation-mark"
      data-book-mark={pen.style}
      data-annotation-color={pen.color}
    >
      {text}
    </mark>
  );
}
