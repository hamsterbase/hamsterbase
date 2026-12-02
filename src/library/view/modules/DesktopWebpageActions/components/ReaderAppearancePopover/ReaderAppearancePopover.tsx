import { IconButton, Popover, Segmented, type PopoverAnchor } from '@hamsterbase/ui';
import { CaseSensitive } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { ReaderAppearanceControls } from '@/base/react/ReaderAppearanceControls/ReaderAppearanceControls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';

/** anchor 指定浮层对齐的元素：按钮位于操作组左侧，与整组右缘对齐可少遮挡正文。 */
export function ReaderAppearancePopover({ anchor }: { readonly anchor?: PopoverAnchor }) {
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeReaderAppearance);
  const [open, setOpen] = useState(false);
  const label = localize('reader.appearance');
  return (
    <Popover
      anchor={anchor}
      align="end"
      offset={6}
      backdrop
      open={open}
      onOpenChange={setOpen}
      aria-label={label}
      className="w-[292px] max-w-[calc(100vw-24px)] !p-4"
      trigger={
        <IconButton variant="ghost" pressed={open} title={label} aria-label={label}>
          <CaseSensitive aria-hidden size={18} strokeWidth={1.6} />
        </IconButton>
      }
    >
      <h2 className="mb-3 text-sm font-semibold text-ink">{label}</h2>
      <ReaderAppearanceControls
        device="desktop"
        value={preferences.readerAppearance}
        onChange={(change) => preferences.updateReaderAppearance(change)}
        renderChoices={({ label: groupLabel, value, options, onChange }) => (
          <Segmented aria-label={groupLabel} value={value} items={options} onChange={onChange} />
        )}
      />
    </Popover>
  );
}
