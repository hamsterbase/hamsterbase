import { FileText } from 'lucide-react';
import type { Ref } from 'react';

export function ReaderNoteIcon({ ref }: { readonly ref?: Ref<SVGSVGElement> }) {
  return (
    <span hidden data-reader-note-icon>
      <FileText ref={ref} aria-hidden size={16} strokeWidth={1.8} />
    </span>
  );
}
