import type { ActionSheetItem } from '@hamsterbase/ui/mobile';
import { CaseSensitive, Languages, LoaderCircle, SlidersHorizontal } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';

/** 移动端阅读器更多抽屉中的阅读工具：阅读外观、一键翻译切换与翻译选项二级抽屉入口。 */
export function useReaderToolActions({
  onOpenAppearance,
  onOpenTranslation,
}: {
  readonly onOpenAppearance: () => void;
  readonly onOpenTranslation: () => void;
}): readonly ActionSheetItem[] {
  const imports = useService(IWebImportHost);
  const reader = useService(IMobileReaderService);
  useWatchEvent(reader.onDidChange);

  const { displayMode, readerStatus } = reader.state;
  const translation = reader.translation;
  const appearance: ActionSheetItem = {
    id: 'appearance',
    label: localize('reader.appearance'),
    icon: <CaseSensitive size={19} strokeWidth={1.75} />,
    disabled: displayMode !== 'reader' || readerStatus !== 'ready',
    'data-testid': 'mobile-reader-appearance-action',
    onSelect: onOpenAppearance,
  };
  if (imports.native?.hideTranslationEntries) return [appearance];
  return [
    appearance,
    {
      id: 'translation',
      label: localize(translation.active ? 'translation.off' : 'translation.start'),
      icon: translation.loading ? (
        <LoaderCircle size={18} strokeWidth={1.8} className="m-spin" />
      ) : (
        <Languages size={18} strokeWidth={1.8} />
      ),
      disabled: readerStatus !== 'ready',
      'data-testid': 'mobile-reader-translation',
      onSelect: () => reader.toggleTranslation(),
    },
    {
      id: 'translation-options',
      label: localize('translation.options'),
      icon: <SlidersHorizontal size={17} strokeWidth={1.75} />,
      'data-testid': 'mobile-reader-translation-options',
      onSelect: onOpenTranslation,
    },
  ];
}
