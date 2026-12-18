import { Slash } from 'lucide-react';
import type { Pen } from '../../ebookPen';

export function PenIcon({ pen, remove }: { pen: Pen; remove?: boolean }) {
  return (
    <span
      className="m-pen-sample"
      aria-hidden
      data-annotation-color={pen.color}
      data-style={pen.style}
    >
      A{remove && <Slash size={22} strokeWidth={2.2} />}
    </span>
  );
}
