import { Copy, NotebookPen } from 'lucide-react';
import { useCallback } from 'react';
import { localize } from '@/base/locales/nls';
import { MobileAnnotationColors } from '@/mobile/view/shared/components/MobileAnnotationColors/MobileAnnotationColors';
import { type EbookViewportRect } from '@/services/ebook/common/EbookReaderSession';
import type { Pen } from '../../ebookPen';
import { PenIcon } from '../PenIcon/PenIcon';
import { PenStyles } from '../PenStyles/PenStyles';
import './ebookMarkMenu.css';

function placeMenu(element: HTMLDivElement, rect: EbookViewportRect) {
  const viewport = window.visualViewport;
  const place = () => {
    const { width, height } = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const inset = (side: string) =>
      8 + (parseFloat(style.getPropertyValue('--m-safe-' + side)) || 0);
    const top = (viewport?.offsetTop ?? 0) + inset('top');
    const bottom =
      (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - inset('bottom');
    const left = (viewport?.offsetLeft ?? 0) + inset('left');
    const right =
      (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth) - inset('right');
    const center = rect.left + rect.width / 2;
    const x = Math.max(left, Math.min(center - width / 2, right - width));
    const below = rect.top + rect.height + 28;
    const above = rect.top - height - 12;
    const upwards = below + height > bottom && (above >= top || rect.top - top > bottom - below);
    const y = upwards ? above : below;
    element.dataset.placement = upwards ? 'above' : 'below';
    element.style.setProperty(
      '--mark-anchor',
      Math.max(18, Math.min(width - 18, center - x)) + 'px',
    );
    element.style.left = x + 'px';
    element.style.top = Math.max(top, Math.min(y, bottom - height)) + 'px';
  };
  place();
  const observer = new ResizeObserver(place);
  observer.observe(element);
  window.addEventListener('resize', place);
  viewport?.addEventListener('resize', place);
  viewport?.addEventListener('scroll', place);
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', place);
    viewport?.removeEventListener('resize', place);
    viewport?.removeEventListener('scroll', place);
  };
}

export function EbookMarkMenu({
  rect,
  pen,
  marked,
  busy,
  copy,
  mark,
  remove,
  note,
  change,
  dismiss,
}: {
  rect: EbookViewportRect;
  pen: Pen;
  marked: boolean;
  busy: boolean;
  copy(): void;
  mark(): void;
  remove(): void;
  note(): void;
  change: (pen: Pen) => void;
  dismiss(): void;
}) {
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      const detach = placeMenu(element, rect);
      const outside = (event: PointerEvent) => {
        if (!busy && !element.contains(event.target as Node)) dismiss();
      };
      document.addEventListener('pointerdown', outside);
      return () => {
        detach();
        document.removeEventListener('pointerdown', outside);
      };
    },
    [rect, busy, dismiss],
  );
  return (
    <div
      className="m-ebook-mark"
      role="toolbar"
      aria-label={localize('annotation.actions')}
      data-testid="mobile-ebook-selection"
      ref={attach}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="m-mark-actions">
        <button type="button" disabled={busy} onClick={copy}>
          <Copy size={19} strokeWidth={1.75} aria-hidden />
          {localize('common.copy')}
        </button>
        <button type="button" disabled={busy} onClick={marked ? remove : mark}>
          <PenIcon pen={pen} remove={marked} />
          {localize(marked ? 'ebook.removeMark' : 'ebook.mark')}
        </button>
        <button type="button" disabled={busy} onClick={note}>
          <NotebookPen size={19} strokeWidth={1.75} aria-hidden />
          {localize('ebook.note')}
        </button>
      </div>
      {marked && (
        <div className="m-mark-options">
          <PenStyles pen={pen} busy={busy} change={change} />
          <MobileAnnotationColors
            value={pen.color}
            disabled={busy}
            onChange={(color) => change({ ...pen, color })}
          />
        </div>
      )}
    </div>
  );
}
