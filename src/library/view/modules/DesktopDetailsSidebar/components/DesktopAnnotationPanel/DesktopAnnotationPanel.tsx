import type { WebpageAnnotation, WebpageAnnotationChanges, WebpageId } from '@hamsterbase/domain';
import { DesktopAnnotationList } from '@/library/view/shared/components/DesktopAnnotationList/DesktopAnnotationList';
import { localize } from '@/base/locales/nls';
import { AnnotationListViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { AnnotationListViewModel } from '@/library/view/modules/DesktopDetailsSidebar/view-models/AnnotationListViewModel';
import { useView } from '@/library/view/shared/hooks/useView';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';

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
  const viewModel = useView(AnnotationListViewId, AnnotationListViewModel);

  return (
    <DesktopAnnotationList
      annotations={webpageId ? annotations : []}
      activeAnnotationId={activeAnnotationId}
      emptyLabel={localize(webpageId ? 'annotation.empty' : 'annotation.selectPage')}
      testId={desktopTestIds.annotationList}
      attachList={viewModel?.attachList}
      onDelete={onDelete}
      onFocus={onFocus}
      onUpdate={async (id, changes) => {
        if (webpageId) await onUpdate(webpageId, id, changes);
      }}
    />
  );
}
