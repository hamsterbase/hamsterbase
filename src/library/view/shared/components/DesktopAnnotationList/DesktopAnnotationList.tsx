import type { WebpageAnnotationChanges } from '@hamsterbase/domain';
import { EmptyState } from '@hamsterbase-modules/ui';
import { Fragment, useCallback, useRef } from 'react';
import { localize } from '@/base/locales/nls';
import { EbookAnnotationLocation } from '@/base/react/EbookAnnotationLocation/EbookAnnotationLocation';
import type { ReaderAnnotation } from '@/core/readerAnnotations';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import { DesktopAnnotationCard } from '../DesktopAnnotationCard/DesktopAnnotationCard';

export function DesktopAnnotationList({
  annotations,
  activeAnnotationId,
  emptyLabel,
  testId,
  attachList,
  onDelete,
  onFocus,
  onUpdate,
}: {
  readonly annotations: readonly ReaderAnnotation[];
  readonly activeAnnotationId?: string;
  readonly emptyLabel: string;
  readonly testId: string;
  readonly attachList?: (list: HTMLDivElement | null) => (() => void) | undefined;
  readonly onDelete: (id: string) => Promise<void>;
  readonly onFocus: (id: string) => void;
  readonly onUpdate: (id: string, changes: WebpageAnnotationChanges) => Promise<void>;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const bindList = useCallback(
    (element: HTMLDivElement | null) => {
      listRef.current = element;
      if (attachList) return attachList(element);
      element?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
    },
    [attachList, activeAnnotationId],
  );
  if (annotations.length === 0) {
    return (
      <div className={annotationStyles.Empty} role="status">
        <EmptyState size="sm" description={emptyLabel} />
      </div>
    );
  }

  return (
    <div
      onKeyDown={(event) => {
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.nativeEvent.isComposing
        )
          return;
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        const target = event.target as HTMLElement;
        // 编辑备注、操作调色板时保留控件本身的方向键行为。
        if (!target.matches('[data-annotation-quote]') && target !== event.currentTarget) return;
        event.preventDefault();
        const current = annotations.findIndex((annotation) => annotation.id === activeAnnotationId);
        const next =
          current < 0
            ? event.key === 'ArrowDown'
              ? 0
              : annotations.length - 1
            : Math.max(
                0,
                Math.min(annotations.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)),
              );
        const annotation = annotations[next];
        if (!annotation) return;
        onFocus(annotation.id);
        const quote =
          listRef.current?.querySelectorAll<HTMLButtonElement>('[data-annotation-quote]')[next];
        quote?.focus({ preventScroll: true });
      }}
      tabIndex={0}
      aria-label={localize('library.annotations')}
      ref={bindList}
      className={annotationStyles.List}
      data-testid={testId}
    >
      {annotations.map((annotation, index) => (
        <Fragment key={annotation.id}>
          {(annotation.chapter || annotation.pageLabel) && (
            <EbookAnnotationLocation item={annotation} previous={annotations[index - 1]} />
          )}
          <DesktopAnnotationCard
            active={annotation.id === activeAnnotationId}
            annotation={annotation}
            onDelete={onDelete}
            onFocus={onFocus}
            onUpdate={onUpdate}
          />
        </Fragment>
      ))}
    </div>
  );
}
