import { Select, Sheet } from '@hamsterbase/ui/mobile';
import { Copy, Ellipsis } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  displayAnnotationColor,
  webpageAnnotationColors,
  type WebpageAnnotationColor,
} from '@/base/webpage-annotations/webpageAnnotations';
import { compareAnnotations } from '@/core/annotationSort';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileAnnotationActionSheet } from '../MobileAnnotationActionSheet/MobileAnnotationActionSheet';
import './mobileAnnotationListSheet.css';

type AnnotationListFilter = 'all' | 'noted' | WebpageAnnotationColor;
type AnnotationListSort = 'position' | 'newest';

/** 当前网页的批注列表：支持筛选、排序、复制全部与单项菜单；点原文跳到正文，点备注编辑后返回列表。 */
export function MobileAnnotationListSheet({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const reader = useService(IMobileReaderService);
  useWatchEvent(reader.annotations.onDidChange);

  const [filter, setFilter] = useState<AnnotationListFilter>('all');
  const [sort, setSort] = useState<AnnotationListSort>('position');
  const [actionId, setActionId] = useState<string>();

  if (!open) return null;

  const { items } = reader.annotations;
  const filtered = items.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'noted') return Boolean(item.note.trim());
    return displayAnnotationColor(item.color) === filter;
  });

  const sorted = [...filtered];
  if (sort === 'newest') {
    // oxlint-disable-next-line unicorn/no-array-sort -- Array#toSorted 不在当前 ES2022 lib 中。
    sorted.sort((left, right) =>
      compareAnnotations(left, right, { field: 'createdAt', direction: 'desc' }),
    );
  } else if (sorted.length > 1) {
    const order = reader.annotations.readingOrder();
    // oxlint-disable-next-line unicorn/no-array-sort -- Array#toSorted 不在当前 ES2022 lib 中。
    sorted.sort((left, right) => reader.annotations.compareReadingOrder(left, right, order));
  }

  const actionAnnotation = actionId ? items.find((item) => item.id === actionId) : undefined;

  return (
    <>
      <Sheet
        open={open}
        title={
          items.length > 0
            ? `${localize('library.annotations')} (${items.length})`
            : localize('library.annotations')
        }
        closeLabel={localize('common.close')}
        data-testid="mobile-annotation-list"
        action={
          items.length > 0 ? (
            <button
              type="button"
              className="m-annotation-list-copy-btn"
              disabled={sorted.length === 0}
              aria-label={localize('annotation.copyAll')}
              data-testid="mobile-annotation-copy-all"
              onClick={() => void reader.annotations.copyAll(sorted)}
            >
              <Copy aria-hidden size={17} strokeWidth={1.75} />
            </button>
          ) : undefined
        }
        onClose={() => {
          setActionId(undefined);
          onClose();
        }}
      >
        {items.length === 0 ? (
          <MobileEmptyState
            title={localize('annotation.empty')}
            description={localize('annotation.emptyDescription')}
          />
        ) : (
          <div className="m-annotation-list-panel">
            <div className="m-annotation-filter-strip">
              <div className="m-annotation-filter-pills">
                <button
                  type="button"
                  className="m-annotation-filter-pill"
                  aria-pressed={filter === 'all'}
                  onClick={() => setFilter('all')}
                >
                  {localize('annotation.filterAll')}
                </button>
                <button
                  type="button"
                  className="m-annotation-filter-pill"
                  aria-pressed={filter === 'noted'}
                  onClick={() => setFilter(filter === 'noted' ? 'all' : 'noted')}
                >
                  {localize('annotation.filterWithNote')}
                </button>
                {webpageAnnotationColors.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className="m-annotation-color-filter"
                    data-annotation-color={color}
                    aria-label={localize(`annotation.color.${color}`)}
                    aria-pressed={filter === color}
                    onClick={() => setFilter(filter === color ? 'all' : color)}
                  >
                    <span className="m-annotation-color-dot" />
                  </button>
                ))}
              </div>
              <Select
                aria-label={localize('mobile.sort')}
                value={sort}
                options={[
                  { value: 'position', label: localize('annotation.sortPosition') },
                  { value: 'newest', label: localize('annotation.sortNewest') },
                ]}
                onChange={(next) => setSort(next === 'newest' ? 'newest' : 'position')}
              />
            </div>

            {sorted.length === 0 ? (
              <p className="m-annotation-filter-empty">{localize('annotation.filterEmpty')}</p>
            ) : (
              <ul className="m-annotation-list">
                {sorted.map((annotation) => (
                  <li
                    key={annotation.id}
                    className="m-annotation-item"
                    data-annotation-color={displayAnnotationColor(annotation.color)}
                    data-testid="mobile-annotation-item"
                  >
                    <div className="m-annotation-item-head">
                      <button
                        type="button"
                        className="m-annotation-item-text"
                        onClick={() => {
                          setActionId(undefined);
                          onClose();
                          reader.revealAnnotation(annotation.id);
                        }}
                      >
                        <mark className="m-annotation-mark">{annotation.text}</mark>
                      </button>
                      <button
                        type="button"
                        className="m-icon-button m-annotation-item-more"
                        aria-label={localize('annotation.actions')}
                        aria-haspopup="dialog"
                        data-testid="mobile-annotation-item-more"
                        onClick={() => setActionId(annotation.id)}
                      >
                        <Ellipsis aria-hidden size={17} strokeWidth={1.75} />
                      </button>
                    </div>
                    <button
                      type="button"
                      className={
                        annotation.note.trim()
                          ? 'm-annotation-item-note'
                          : 'm-annotation-item-note is-empty'
                      }
                      data-testid="mobile-annotation-edit"
                      onClick={() => {
                        setActionId(undefined);
                        reader.annotations.edit(annotation.id, true);
                      }}
                    >
                      {annotation.note.trim() || localize('annotation.notePlaceholder')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Sheet>

      <MobileAnnotationActionSheet
        annotation={actionAnnotation}
        onClose={() => setActionId(undefined)}
      />
    </>
  );
}
