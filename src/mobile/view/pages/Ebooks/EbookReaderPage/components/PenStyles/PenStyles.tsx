import { EBOOK_ANNOTATION_STYLES } from '@hamsterbase/domain';
import { localize } from '@/base/locales/nls';
import type { Pen } from '../../ebookPen';
import { PenIcon } from '../PenIcon/PenIcon';

export function PenStyles({
  pen,
  busy,
  change,
}: {
  pen: Pen;
  busy: boolean;
  change: (pen: Pen) => void;
}) {
  return (
    <div className="m-pen-styles" role="group" aria-label={localize('ebook.penStyle')}>
      {EBOOK_ANNOTATION_STYLES.map((style) => (
        <button
          type="button"
          key={style}
          disabled={busy}
          aria-label={localize(`ebook.${style}`)}
          aria-pressed={style === pen.style}
          onClick={() => change({ ...pen, style })}
        >
          <PenIcon pen={{ ...pen, style }} />
        </button>
      ))}
    </div>
  );
}
