import type { PopoverAnchor } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { DEFAULT_READER_APPEARANCE } from '@/base/webpage-reader/readerAppearance';
import { ReadingAppearancePopover } from '@/library/view/shared/components/ReadingAppearancePopover/ReadingAppearancePopover';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';

/** 网页阅读外观浮层：与 EPUB/PDF 共用统一阅读排版组件与带实时预览的自定义大弹窗。 */
export function ReaderAppearancePopover({ anchor }: { readonly anchor?: PopoverAnchor }) {
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeReaderAppearance);
  useWatchEvent(preferences.onDidChangeTheme);

  return (
    <ReadingAppearancePopover
      media="webpage"
      anchor={anchor}
      appTheme={preferences.theme}
      value={preferences.readerAppearance}
      triggerLabel={localize('reader.appearance')}
      triggerTestId="desktop-reader-appearance"
      customizeTestId="desktop-reader-customize"
      onChange={(change) => preferences.updateReaderAppearance(change)}
      onReset={() => preferences.updateReaderAppearance(DEFAULT_READER_APPEARANCE)}
    />
  );
}
