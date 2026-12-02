import { localize } from '@/base/locales/nls';
import type { WebpageAnnotation, WebpageAnnotationChanges } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import { useRef } from 'react';
import { AnnotationListViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { AnnotationListViewModel } from '@/library/view/modules/DesktopDetailsSidebar/view-models/AnnotationListViewModel';
import { useView } from '@/library/view/shared/hooks/useView';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { EmptyState } from '@hamsterbase/ui';
import { DesktopAnnotationCard } from '@/library/view/modules/DesktopDetailsSidebar/components/DesktopAnnotationCard/DesktopAnnotationCard';

export function DesktopAnnotationPanel({
  annotations,
  activeAnnotationId,
  webpageId,
  onDelete,
  onFocus,
  onUpdate,
}: {
  readonly annotations: readonly WebpageAnnotation[];
  readonly activeAnnotationId?: string;
  readonly webpageId?: WebpageId;
  readonly onDelete: (annotationId: string) => Promise<void>;
  readonly onFocus: (annotationId: string) => void;
  readonly onUpdate: (
    webpageId: WebpageId,
    annotationId: string,
    changes: WebpageAnnotationChanges,
  ) => Promise<void>;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const viewModel = useView(AnnotationListViewId, AnnotationListViewModel);

  if (!webpageId || annotations.length === 0) {
    return (
      <div className={annotationStyles.Empty} role="status">
        <EmptyState
          size="sm"
          description={localize(webpageId ? 'annotation.empty' : 'annotation.selectPage')}
        />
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
          listRef.current?.children[next]?.querySelector<HTMLButtonElement>(
            '[data-annotation-quote]',
          );
        quote?.focus({ preventScroll: true });
      }}
      tabIndex={0}
      aria-label={localize('library.annotations')}
      ref={(element) => {
        listRef.current = element;
        return viewModel?.attachList(element);
      }}
      className={annotationStyles.List}
      data-testid={desktopTestIds.annotationList}
    >
      {annotations.map((annotation) => (
        <DesktopAnnotationCard
          active={annotation.id === activeAnnotationId}
          annotation={annotation}
          key={annotation.id}
          onDelete={onDelete}
          onFocus={onFocus}
          onUpdate={(id, changes) => onUpdate(webpageId, id, changes)}
        />
      ))}
    </div>
  );
}
