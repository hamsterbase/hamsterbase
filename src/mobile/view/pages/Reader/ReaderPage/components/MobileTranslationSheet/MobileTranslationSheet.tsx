import { SettingsGroup, Sheet } from '@hamsterbase/ui/mobile';
import { RotateCw, Settings } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { languageName, translationLanguages } from '@/base/webpage-translation/translationConfig';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';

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

  return (
    <Sheet
      open={open}
      aria-label={localize('translation.options')}
      data-testid="mobile-translation-sheet"
      onClose={onClose}
    >
      <SettingsGroup
        items={[
          {
            id: 'mode',
            type: 'select',
            title: localize('translation.mode'),
            value: translation.mode,
            options: [
              { value: 'bilingual', label: localize('translation.bilingual') },
              { value: 'translated-only', label: localize('translation.translatedOnly') },
            ],
            disabled,
            'data-testid': 'mobile-reader-translation-mode',
            onChange: (value) =>
              translation.setOptions({
                displayMode: value === 'bilingual' ? 'bilingual' : 'translated-only',
              }),
          },
          {
            id: 'target',
            type: 'select',
            title: localize('translation.target'),
            value: translation.preferredLanguage,
            options: ['app', ...translationLanguages].map((value) => ({
              value,
              label: languageName(value),
            })),
            disabled,
            'data-testid': 'mobile-reader-translation-target',
            onChange: (targetLanguage) => translation.setOptions({ targetLanguage }),
          },
        ]}
      />
      <SettingsGroup
        items={[
          {
            id: 'restart',
            type: 'button',
            title: localize('translation.restart'),
            icon: <RotateCw size={18} strokeWidth={1.8} />,
            disabled,
            onClick: () => {
              onClose();
              reader.showTranslation(true);
            },
          },
          {
            id: 'settings',
            type: 'button',
            title: localize('translation.settings'),
            icon: <Settings size={18} strokeWidth={1.8} />,
            onClick: () => {
              onClose();
              reader.openTranslationSettings();
            },
          },
        ]}
      />
    </Sheet>
  );
}
