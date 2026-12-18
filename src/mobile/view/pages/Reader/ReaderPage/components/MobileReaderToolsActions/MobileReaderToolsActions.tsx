import { CaseSensitive, Languages, LoaderCircle, SlidersHorizontal } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';

/** 移动端阅读器更多抽屉中的阅读工具分组：阅读外观、一键翻译切换与翻译选项二级抽屉入口。 */
export function MobileReaderToolsActions({
  onOpenAppearance,
  onOpenTranslation,
  onClose,
}: {
  readonly onOpenAppearance: () => void;
  readonly onOpenTranslation: () => void;
  readonly onClose: () => void;
}) {
  const imports = useService(IWebImportHost);
  const reader = useService(IMobileReaderService);
  useWatchEvent(reader.onDidChange);

  const { displayMode, readerStatus } = reader.state;
  const translation = reader.translation;
  const appearanceDisabled = displayMode !== 'reader' || readerStatus !== 'ready';
  const translationDisabled = readerStatus !== 'ready';

  return (
    <div className="m-sheet-group">
      <button
        type="button"
        className="m-sheet-action"
        disabled={appearanceDisabled}
        data-testid="mobile-reader-appearance-action"
        onClick={onOpenAppearance}
      >
        <span>{localize('reader.appearance')}</span>
        <CaseSensitive aria-hidden size={19} strokeWidth={1.75} className="m-sheet-icon" />
      </button>
      {!imports.native?.hideTranslationEntries && (
        <>
          <button
            type="button"
            className="m-sheet-action"
            disabled={translationDisabled}
            data-testid="mobile-reader-translation"
            onClick={() => {
              onClose();
              reader.toggleTranslation();
            }}
          >
            <span>{localize(translation.active ? 'translation.off' : 'translation.start')}</span>
            {translation.loading ? (
              <LoaderCircle
                aria-hidden
                size={18}
                strokeWidth={1.8}
                className="m-sheet-icon m-spin"
              />
            ) : (
              <Languages aria-hidden size={18} strokeWidth={1.8} className="m-sheet-icon" />
            )}
          </button>
          <button
            type="button"
            className="m-sheet-action"
            data-testid="mobile-reader-translation-options"
            onClick={onOpenTranslation}
          >
            <span>{localize('translation.options')}</span>
            <SlidersHorizontal aria-hidden size={17} strokeWidth={1.75} className="m-sheet-icon" />
          </button>
        </>
      )}
    </div>
  );
}
