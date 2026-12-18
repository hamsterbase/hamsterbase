import { webpageDomain } from '@hamsterbase/domain';
import './styles/annotationSummary.css';
import { Button, EmptyState, Spinner } from '@hamsterbase-modules/ui';
import { CircleAlert, Highlighter, RefreshCw } from 'lucide-react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  annotationEntryKey,
  IAnnotationSummaryService,
} from '@/library/services/annotation-summary/annotationSummaryService';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { AnnotationSummaryHeader } from './components/AnnotationSummaryHeader/AnnotationSummaryHeader';
import { AnnotationSummaryItem } from './components/AnnotationSummaryItem/AnnotationSummaryItem';
import { annotationSummaryStyles } from './styles/annotationSummaryStyles';
import {
  formatAnnotationClock,
  formatAnnotationDayLabel,
  groupAnnotationsByDay,
} from './utils/annotationDates';

/** 跨网页全局批注汇总模块：按网页或按时间汇总全部网页批注，支持排序、筛选、原位编辑与跳转原文。 */
export function AnnotationSummary() {
  const locale = getCurrentLocale();
  const service = useService(IAnnotationSummaryService);
  useWatchEvent(service.onDidChange);
  const {
    phase,
    loaded,
    totalCount,
    visibleEntries,
    groups,
    groupBy,
    sort,
    colors,
    notesOnly,
    filtered,
    expandedKey,
    error,
  } = service.state;

  const dayGroups =
    groupBy === 'time' ? groupAnnotationsByDay(visibleEntries, sort.field, locale) : [];

  return (
    <section className={annotationSummaryStyles.Root} data-testid={desktopTestIds.annotationsPage}>
      <AnnotationSummaryHeader
        totalCount={totalCount}
        visibleCount={visibleEntries.length}
        filtered={filtered}
        loaded={loaded}
        groupBy={groupBy}
        sort={sort}
        colors={colors}
        notesOnly={notesOnly}
        onGroupByChange={(next) => service.setGroupBy(next)}
        onSortChange={(change) => service.setSort(change)}
        onToggleColor={(color) => service.toggleColor(color)}
        onNotesOnlyChange={(enabled) => service.setNotesOnly(enabled)}
        onResetFilters={() => service.resetFilters()}
      />

      <div className={annotationSummaryStyles.Scroll}>
        {phase === 'loading' && !loaded ? (
          <div className={annotationSummaryStyles.Empty} role="status">
            <EmptyState
              size="sm"
              media={<Spinner className="size-[26px]" strokeWidth={1.3} />}
              title={localize('common.loading')}
            />
          </div>
        ) : phase === 'error' && !loaded ? (
          <div className={annotationSummaryStyles.Empty} role="alert">
            <EmptyState
              size="sm"
              media={<CircleAlert size={26} strokeWidth={1.3} />}
              title={localize('annotations.loadFailed')}
              description={error}
              action={
                <Button size="lg" variant="secondary" onClick={() => void service.reload()}>
                  <RefreshCw size={14} strokeWidth={1.7} />
                  {localize('common.retry')}
                </Button>
              }
            />
          </div>
        ) : totalCount === 0 ? (
          <div
            className={annotationSummaryStyles.Empty}
            data-testid={desktopTestIds.annotationsEmpty}
          >
            <EmptyState
              size="sm"
              media={<Highlighter size={26} strokeWidth={1.3} />}
              title={localize('annotation.empty')}
              description={localize('annotation.emptyDescription')}
            />
          </div>
        ) : visibleEntries.length === 0 ? (
          <div
            className={annotationSummaryStyles.Empty}
            data-testid={desktopTestIds.annotationsEmpty}
          >
            <EmptyState
              size="sm"
              title={localize('annotations.filteredEmpty')}
              description={localize('annotations.filteredEmptyDescription')}
              action={
                <Button size="md" variant="secondary" onClick={() => service.resetFilters()}>
                  {localize('annotations.resetFilters')}
                </Button>
              }
            />
          </div>
        ) : groupBy === 'webpage' ? (
          <div className={annotationSummaryStyles.WebpageColumn}>
            {groups.map(({ webpage, annotations, sortTimestamp }) => (
              <section
                key={webpage.id}
                className={annotationSummaryStyles.WebpageGroup}
                data-testid={desktopTestIds.annotationsGroup}
              >
                <header className={annotationSummaryStyles.WebpageHeader}>
                  <button
                    type="button"
                    className={annotationSummaryStyles.WebpageTitle}
                    onClick={() => void service.openWebpage(webpage.id)}
                  >
                    {webpage.title}
                  </button>
                  <div className={annotationSummaryStyles.WebpageMeta}>
                    <span>{webpageDomain(webpage.url) || localize('library.localSnapshot')}</span>
                    <span aria-hidden>·</span>
                    <span>{formatAnnotationDayLabel(sortTimestamp, locale)}</span>
                  </div>
                </header>
                <div className={annotationSummaryStyles.ItemList}>
                  {annotations.map((annotation) => {
                    const key = annotationEntryKey(webpage.id, annotation.id);
                    return (
                      <AnnotationSummaryItem
                        key={key}
                        webpage={webpage}
                        annotation={annotation}
                        expanded={expandedKey === key}
                        onExpand={() => service.setExpanded(key)}
                        onCollapse={() => service.setExpanded(undefined)}
                        onUpdate={(changes) =>
                          service.updateAnnotation(webpage.id, annotation.id, changes)
                        }
                        onDelete={() => service.deleteAnnotation(webpage.id, annotation.id)}
                        onCopyAnnotation={() => service.copyAnnotation(annotation.text)}
                        onCopyNote={() => service.copyNote(annotation.note)}
                        onOpenWebpage={() => service.openWebpage(webpage.id)}
                        onOpenAnnotation={() => service.openAnnotation(webpage.id, annotation.id)}
                      />
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className={annotationSummaryStyles.TimelineRoot}>
            {dayGroups.map((day) => (
              <section key={day.key} className={annotationSummaryStyles.DaySection}>
                <div className={annotationSummaryStyles.DayLabel}>
                  <span>{day.label}</span>
                  <small className={annotationSummaryStyles.DaySubLabel}>{day.subLabel}</small>
                </div>
                <div className={annotationSummaryStyles.ItemList}>
                  {day.items.map(({ webpage, annotation }) => {
                    const key = annotationEntryKey(webpage.id, annotation.id);
                    return (
                      <AnnotationSummaryItem
                        key={key}
                        webpage={webpage}
                        annotation={annotation}
                        expanded={expandedKey === key}
                        sourceTime={formatAnnotationClock(annotation[sort.field], locale)}
                        onExpand={() => service.setExpanded(key)}
                        onCollapse={() => service.setExpanded(undefined)}
                        onUpdate={(changes) =>
                          service.updateAnnotation(webpage.id, annotation.id, changes)
                        }
                        onDelete={() => service.deleteAnnotation(webpage.id, annotation.id)}
                        onCopyAnnotation={() => service.copyAnnotation(annotation.text)}
                        onCopyNote={() => service.copyNote(annotation.note)}
                        onOpenWebpage={() => service.openWebpage(webpage.id)}
                        onOpenAnnotation={() => service.openAnnotation(webpage.id, annotation.id)}
                      />
                    );
                  })}
                </div>
                <div aria-hidden />
              </section>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
