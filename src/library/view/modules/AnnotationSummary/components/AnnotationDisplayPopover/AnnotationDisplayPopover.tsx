import { IconButton, Popover, Switch } from '@hamsterbase/ui';
import { Check, Settings2, StickyNote } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import {
  webpageAnnotationColors,
  type WebpageAnnotationColor,
} from '@/base/webpage-annotations/webpageAnnotations';
import type { AnnotationSort } from '@/core/annotationSort';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import { annotationSummaryStyles } from '../../styles/annotationSummaryStyles';
import { AnnotationSortControl } from '../AnnotationSortControl/AnnotationSortControl';

/** 批注汇总页顶栏右侧的显示、排序与筛选浮层。 */
export function AnnotationDisplayPopover({
  sort,
  colors,
  notesOnly,
  filtered,
  onSortChange,
  onToggleColor,
  onNotesOnlyChange,
  onResetFilters,
}: {
  readonly sort: AnnotationSort;
  readonly colors: readonly WebpageAnnotationColor[];
  readonly notesOnly: boolean;
  readonly filtered: boolean;
  readonly onSortChange: (change: Partial<AnnotationSort>) => void;
  readonly onToggleColor: (color: WebpageAnnotationColor) => void;
  readonly onNotesOnlyChange: (enabled: boolean) => void;
  readonly onResetFilters: () => void;
}) {
  const [open, setOpen] = useState(false);
  const label = localize('annotations.displayOptions');

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      offset={6}
      aria-label={label}
      className="hb-ann-display-popover"
      data-testid={desktopTestIds.annotationsDisplayPopover}
      trigger={
        <span className={annotationSummaryStyles.FilterButtonWrap}>
          <IconButton
            size="sm"
            variant="ghost"
            pressed={open}
            title={label}
            aria-label={label}
            data-testid={desktopTestIds.annotationsDisplayButton}
          >
            <Settings2 aria-hidden size={14} strokeWidth={1.5} />
          </IconButton>
          {filtered ? <span aria-hidden className={annotationSummaryStyles.FilterDot} /> : null}
        </span>
      }
    >
      <div className={annotationSummaryStyles.PopoverRow}>
        <span className={annotationSummaryStyles.PopoverLabel}>{localize('list.ordering')}</span>
        <AnnotationSortControl value={sort} onChange={onSortChange} />
      </div>

      <hr className={annotationSummaryStyles.PopoverDivider} />

      <div className={annotationSummaryStyles.PopoverSection}>
        <div className={annotationSummaryStyles.PopoverHeaderRow}>
          <span className={annotationSummaryStyles.PopoverSubLabel}>
            {localize('annotation.color')}
          </span>
          {filtered ? (
            <button
              type="button"
              className={annotationSummaryStyles.PopoverReset}
              onClick={onResetFilters}
            >
              {localize('annotations.resetFilters')}
            </button>
          ) : null}
        </div>
        <div
          className={annotationSummaryStyles.PopoverSwatches}
          role="group"
          aria-label={localize('annotation.color')}
        >
          {webpageAnnotationColors.map((color) => {
            const selected = colors.includes(color);
            return (
              <button
                key={color}
                type="button"
                aria-label={localize(`annotation.color.${color}`)}
                aria-pressed={selected}
                title={localize(`annotation.color.${color}`)}
                className={cx(
                  annotationSummaryStyles.PopoverSwatchButton,
                  selected && annotationSummaryStyles.PopoverSwatchButtonActive,
                )}
                onClick={() => onToggleColor(color)}
              >
                <span
                  className={cx(
                    annotationSummaryStyles.PopoverSwatchCircle,
                    annotationStyles.Color[color],
                  )}
                >
                  {selected ? (
                    <Check
                      aria-hidden
                      className={cx('size-2.5', annotationStyles.ColorCheckTone[color])}
                      strokeWidth={2.4}
                    />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <hr className={annotationSummaryStyles.PopoverDivider} />

      <label className={annotationSummaryStyles.PopoverToggleRow}>
        <StickyNote
          aria-hidden
          className={annotationSummaryStyles.PopoverToggleIcon}
          strokeWidth={1.5}
        />
        <span className={annotationSummaryStyles.PopoverToggleLabel}>
          {localize('annotations.notesOnly')}
        </span>
        <Switch
          checked={notesOnly}
          aria-label={localize('annotations.notesOnly')}
          data-testid={desktopTestIds.annotationsNotesOnly}
          onChange={onNotesOnlyChange}
        />
      </label>
    </Popover>
  );
}
