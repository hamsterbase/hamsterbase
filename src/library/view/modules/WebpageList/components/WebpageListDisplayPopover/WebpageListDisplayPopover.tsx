import type { WebpageSort } from '@hamsterbase/domain';
import '@/library/view/shared/styles/displayPopover.css';
import { IconButton, Popover } from '@hamsterbase-modules/ui';
import { Settings2 } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { WebpageSortControl } from '../WebpageSortControl/WebpageSortControl';

/** 网页列表头部的显示与排序浮层：提供排序字段与升/降序切换。 */
export function WebpageListDisplayPopover({
  sort,
  disabled = false,
  onSortChange,
}: {
  readonly sort: WebpageSort;
  readonly disabled?: boolean;
  readonly onSortChange: (change: Partial<WebpageSort>) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = localize('list.displayOptions');

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      disabled={disabled}
      align="end"
      offset={6}
      aria-label={label}
      className="hb-list-display-popover"
      trigger={
        <IconButton size="sm" variant="ghost" pressed={open} title={label} aria-label={label}>
          <Settings2 aria-hidden size={14} strokeWidth={1.5} />
        </IconButton>
      }
    >
      <div className="hb-list-display-row">
        <span className="hb-list-display-label">{localize('list.ordering')}</span>
        <WebpageSortControl size="small" value={sort} disabled={disabled} onChange={onSortChange} />
      </div>
    </Popover>
  );
}
