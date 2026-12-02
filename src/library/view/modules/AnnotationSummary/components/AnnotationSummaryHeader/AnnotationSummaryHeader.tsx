import { Divider, Segmented } from '@hamsterbase/ui';
import { Clock, FileText } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import type { WebpageAnnotationColor } from '@/base/webpage-annotations/webpageAnnotations';
import type { AnnotationGroupBy, AnnotationSort } from '@/core/annotationSort';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { annotationSummaryStyles } from '../../styles/annotationSummaryStyles';
import { AnnotationDisplayPopover } from '../AnnotationDisplayPopover/AnnotationDisplayPopover';

/** 批注汇总页 44px 顶栏：标题计数、按网页/按时间切换、显示与排序浮层。 */
export function AnnotationSummaryHeader({
  totalCount,
  visibleCount,
  filtered,
  loaded,
  groupBy,
  sort,
  colors,
  notesOnly,
  onGroupByChange,
  onSortChange,
  onToggleColor,
  onNotesOnlyChange,
  onResetFilters,
}: {
  readonly totalCount: number;
  readonly visibleCount: number;
  readonly filtered: boolean;
  readonly loaded: boolean;
  readonly groupBy: AnnotationGroupBy;
  readonly sort: AnnotationSort;
  readonly colors: readonly WebpageAnnotationColor[];
  readonly notesOnly: boolean;
  readonly onGroupByChange: (groupBy: AnnotationGroupBy) => void;
  readonly onSortChange: (change: Partial<AnnotationSort>) => void;
  readonly onToggleColor: (color: WebpageAnnotationColor) => void;
  readonly onNotesOnlyChange: (enabled: boolean) => void;
  readonly onResetFilters: () => void;
}) {
  const countText = loaded
    ? filtered
      ? `${visibleCount} / ${totalCount}`
      : String(totalCount)
    : undefined;

  return (
    <header className={annotationSummaryStyles.Header}>
      <Divider edge="bottom" />
      <div className={annotationSummaryStyles.HeaderTitleGroup}>
        <h1 className={annotationSummaryStyles.HeaderTitle}>{localize('library.annotations')}</h1>
        {countText !== undefined ? (
          <span className={annotationSummaryStyles.HeaderCount}>{countText}</span>
        ) : null}
      </div>

      <div className={annotationSummaryStyles.HeaderCenter}>
        <Segmented<AnnotationGroupBy>
          aria-label={localize('annotations.groupMode')}
          className="!w-auto"
          value={groupBy}
          onChange={onGroupByChange}
          items={[
            {
              value: 'webpage',
              label: localize('annotations.groupByWebpage'),
              icon: <FileText aria-hidden size={13} strokeWidth={1.5} />,
            },
            {
              value: 'time',
              label: localize('annotations.groupByTime'),
              icon: <Clock aria-hidden size={13} strokeWidth={1.5} />,
              'data-testid': desktopTestIds.annotationsModeToggle,
            },
          ]}
        />
      </div>

      <div className={annotationSummaryStyles.HeaderRight}>
        <AnnotationDisplayPopover
          sort={sort}
          colors={colors}
          notesOnly={notesOnly}
          filtered={filtered}
          onSortChange={onSortChange}
          onToggleColor={onToggleColor}
          onNotesOnlyChange={onNotesOnlyChange}
          onResetFilters={onResetFilters}
        />
      </div>
    </header>
  );
}
