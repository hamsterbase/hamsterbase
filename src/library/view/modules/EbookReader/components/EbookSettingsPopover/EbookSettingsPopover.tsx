import type { PopoverAnchor } from '@hamsterbase-modules/ui';
import { resetEbookSettingsPatch, type EbookLayoutKind } from '@/base/ebook-reader/ebookSettings';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ReadingAppearancePopover } from '@/library/view/shared/components/ReadingAppearancePopover/ReadingAppearancePopover';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { IEbookService } from '@/services/ebook/common/ebookService';

/** 电子书阅读排版浮层：复用网页/EPUB/PDF 统一阅读排版组件。 */
export function EbookSettingsPopover({
  anchor,
  layout,
  onOutsideClose,
}: {
  readonly anchor?: PopoverAnchor;
  readonly layout?: EbookLayoutKind;
  readonly onOutsideClose: () => void;
}) {
  const { settings } = useService(IEbookService);
  const preferences = useService(IPreferencesService);
  useWatchEvent(settings.onDidChange);
  useWatchEvent(preferences.onDidChangeTheme);

  return (
    <ReadingAppearancePopover
      media="ebook"
      layout={layout ?? 'reflowable'}
      anchor={anchor}
      appTheme={preferences.theme}
      value={settings.value}
      triggerLabel={localize('ebook.settings')}
      triggerTestId="ebook-settings"
      customizeTestId="ebook-advanced-settings"
      onChange={(change) => settings.update(change)}
      onReset={() => settings.update(resetEbookSettingsPatch(layout))}
      onOutsideClose={onOutsideClose}
    />
  );
}
