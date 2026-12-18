import { Segmented } from '@hamsterbase-modules/ui';
import { BookOpenText, Globe } from 'lucide-react';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { localize } from '@/base/locales/nls';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useService } from '@/base/react/useService';

/** 原文快照与阅读模式切换；无法生成阅读模式时禁用阅读项并提示原因，可用时提示快捷键 R。 */
export function ReaderModeToggle() {
  const interactionService = useService(IWebpageInteractionService);
  useWatchEvent(interactionService.onDidChangeReaderMode);
  const { displayMode, status, canToggle, lastDocumentUnavailable } = interactionService.readerMode;
  const activeMode = displayMode === 'reader' && !lastDocumentUnavailable ? 'reader' : 'snapshot';
  const readerHint = localize(
    status === 'ready'
      ? 'library.readerMode'
      : status === 'unavailable'
        ? 'library.readingUnavailable'
        : 'library.readerPreparing',
  );
  const snapshotTitle =
    activeMode === 'reader' && canToggle
      ? `${localize('library.exitReaderMode')} (R)`
      : localize('library.originalView');
  const readerTitle = canToggle ? `${readerHint} (R)` : readerHint;

  return (
    <Segmented
      aria-label={localize('library.displayMode')}
      className="!w-auto"
      value={activeMode}
      onChange={() => interactionService.toggleReaderMode()}
      items={[
        {
          value: 'snapshot',
          label: localize('library.originalView'),
          icon: <Globe aria-hidden size={13} strokeWidth={1.5} />,
          title: snapshotTitle,
          'aria-keyshortcuts': activeMode === 'reader' && canToggle ? 'R' : undefined,
        },
        {
          value: 'reader',
          label: localize('library.readerView'),
          icon: <BookOpenText aria-hidden size={13} strokeWidth={1.5} />,
          disabled: !canToggle,
          title: readerTitle,
          'aria-label': canToggle ? localize('library.readerView') : readerHint,
          'aria-keyshortcuts': activeMode === 'snapshot' && canToggle ? 'R' : undefined,
          'data-testid': desktopTestIds.readerModeToggle,
        },
      ]}
    />
  );
}
