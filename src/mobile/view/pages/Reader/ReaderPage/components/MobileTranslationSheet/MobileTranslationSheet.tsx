import { RotateCw, Settings } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  languageName,
  translationLanguages,
  type TranslationMode,
} from '@/base/webpage-translation/translationConfig';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import {
  MobileSelectDialog,
  type MobileSelectOption,
} from '@/mobile/view/shared/components/MobileSelectDialog/MobileSelectDialog';
import { MobileSheet } from '@/mobile/view/shared/components/MobileSheet/MobileSheet';

/** 移动端阅读器翻译选项二级抽屉：调整显示模式、目标语言、重新翻译与进入翻译设置。 */
export function MobileTranslationSheet({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const reader = useService(IMobileReaderService);
  useWatchEvent(reader.onDidChange);

  const translation = reader.translation;
  const disabled = reader.state.readerStatus !== 'ready';

  const modeOptions: readonly MobileSelectOption<TranslationMode>[] = [
    { value: 'bilingual', label: localize('translation.bilingual') },
    { value: 'translated-only', label: localize('translation.translatedOnly') },
  ];

  const languageOptions: readonly MobileSelectOption<string>[] = [
    'app',
    ...translationLanguages,
  ].map((value) => ({
    value,
    label: languageName(value),
  }));

  return (
    <MobileSheet
      open={open}
      title={localize('translation.options')}
      testId="mobile-translation-sheet"
      onClose={onClose}
    >
      <div className="m-sheet-group">
        <MobileSelectDialog
          variant="sheet-row"
          label={localize('translation.mode')}
          value={translation.mode}
          options={modeOptions}
          disabled={disabled}
          testId="mobile-reader-translation-mode"
          onChange={(displayMode) => translation.setOptions({ displayMode })}
        />
        <MobileSelectDialog
          variant="sheet-row"
          label={localize('translation.target')}
          value={translation.preferredLanguage}
          options={languageOptions}
          disabled={disabled}
          testId="mobile-reader-translation-target"
          onChange={(targetLanguage) => translation.setOptions({ targetLanguage })}
        />
      </div>

      <div className="m-sheet-group">
        <button
          type="button"
          className="m-sheet-action"
          disabled={disabled}
          onClick={() => {
            onClose();
            reader.showTranslation(true);
          }}
        >
          <span>{localize('translation.restart')}</span>
          <RotateCw aria-hidden size={18} strokeWidth={1.8} className="m-sheet-icon" />
        </button>
        <button
          type="button"
          className="m-sheet-action"
          onClick={() => {
            onClose();
            reader.openTranslationSettings();
          }}
        >
          <span>{localize('translation.settings')}</span>
          <Settings aria-hidden size={18} strokeWidth={1.8} className="m-sheet-icon" />
        </button>
      </div>

      <div className="m-sheet-group">
        <button type="button" className="m-sheet-action is-cancel" onClick={onClose}>
          {localize('common.close')}
        </button>
      </div>
    </MobileSheet>
  );
}
