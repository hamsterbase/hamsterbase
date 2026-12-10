import { RestrictToVerticalAxis } from '@dnd-kit/abstract/modifiers';
import { Accessibility } from '@dnd-kit/dom';
import { RestrictToElement } from '@dnd-kit/dom/modifiers';
import { DragDropProvider, PointerSensor, type DragDropEventHandlers } from '@dnd-kit/react';
import { isSortable } from '@dnd-kit/react/sortable';
import { ChevronRight, CircleAlert, Layers2, Plus } from 'lucide-react';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { SMART_VIEW_SCHEMA_VERSION, type SmartView } from '@/core/smartViewModels';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { MOBILE_VIEW_NEW_PATH, mobileViewPath } from '@/mobile/services/routes/mobileRoutes';
import { MobileSortableViewItem } from '../MobileSortableViewItem/MobileSortableViewItem';

// 仅绑定专用拖拽手柄且已设置 touch-action: none，触屏无需长按延迟即可即时起拖。
const SORTABLE_SENSORS = [PointerSensor.configure({ activationConstraints: () => undefined })];

function filterSortablePlugins<T>(defaults: readonly T[]): T[] {
  return defaults.filter((plugin) => plugin !== Accessibility);
}

/** 移动端资料库页「视图」模块：浏览各智能视图、底部新增视图，右上角进入编辑与拖拽排序态。 */
export function MobileLibraryViewsSection() {
  const smartViewService = useService(ISmartViewService);
  const browsingService = useService(IMobileBrowsingService);
  useWatchEvent(smartViewService.onDidChange);
  useWatchEvent(browsingService.onDidChange);

  const [pendingOrder, setPendingOrder] = useState<readonly string[]>();
  const dragOrderRef = useRef<string[]>(undefined);
  const listRef = useRef<HTMLUListElement>(null);

  const modifiers = useMemo(
    () => [RestrictToVerticalAxis, RestrictToElement.configure({ element: () => listRef.current })],
    [],
  );

  const { views } = smartViewService.getState();
  const viewMatches = browsingService.getViewMatches();
  const isEditing = browsingService.isViewsEditing() && views.length > 0;

  const displayedViews = useMemo((): readonly SmartView[] => {
    if (!pendingOrder) return views;
    const byId = new Map(views.map((view) => [view.id, view]));
    const ordered: SmartView[] = [];
    for (const id of pendingOrder) {
      const found = byId.get(id);
      if (found) {
        ordered.push(found);
        byId.delete(id);
      }
    }
    for (const remaining of byId.values()) ordered.push(remaining);
    return ordered;
  }, [pendingOrder, views]);

  const handleDragStart: DragDropEventHandlers['onDragStart'] = () => {
    dragOrderRef.current = displayedViews.map((view) => view.id);
  };

  const handleDragOver: DragDropEventHandlers['onDragOver'] = (event) => {
    // 统一由 React 受控重排驱动顺序，禁止 OptimisticSortingPlugin 直接挪动受管 DOM 节点。
    event.preventDefault();
    const { source, target } = event.operation;
    if (
      !isSortable(source) ||
      !isSortable(target) ||
      typeof source.id !== 'string' ||
      typeof target.id !== 'string' ||
      source.id === target.id
    ) {
      return;
    }
    const currentIds = dragOrderRef.current ?? displayedViews.map((view) => view.id);
    const fromIndex = currentIds.indexOf(source.id);
    const toIndex = currentIds.indexOf(target.id);
    if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;

    const nextIds = currentIds.slice();
    const [moved] = nextIds.splice(fromIndex, 1);
    if (!moved) return;
    nextIds.splice(toIndex, 0, moved);
    dragOrderRef.current = nextIds;
    setPendingOrder(nextIds);
  };

  const handleDragEnd: DragDropEventHandlers['onDragEnd'] = (event) => {
    const finalOrder = dragOrderRef.current;
    dragOrderRef.current = undefined;
    const { source } = event.operation;
    if (event.canceled || !source || typeof source.id !== 'string' || !finalOrder) {
      setPendingOrder(undefined);
      return;
    }
    const sourceId = source.id;
    const initialIndex = views.findIndex((view) => view.id === sourceId);
    const finalIndex = finalOrder.indexOf(sourceId);
    if (initialIndex === -1 || finalIndex === -1 || initialIndex === finalIndex) {
      setPendingOrder(undefined);
      return;
    }
    setPendingOrder(finalOrder);
    void browsingService.moveView(sourceId, finalIndex).finally(() => {
      if (!dragOrderRef.current) setPendingOrder(undefined);
    });
  };

  const handleReorderKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    viewId: string,
  ) => {
    if (event.key === 'ArrowUp' && index > 0) {
      event.preventDefault();
      void browsingService.moveView(viewId, index - 1);
    } else if (event.key === 'ArrowDown' && index < displayedViews.length - 1) {
      event.preventDefault();
      void browsingService.moveView(viewId, index + 1);
    }
  };

  const listContent =
    displayedViews.length > 0 ? (
      <ul ref={listRef} className="m-nav-list" data-testid="mobile-library-views">
        {displayedViews.map((view, index) => {
          const label = view.name.trim() || localize('view.untitled');
          const matches = viewMatches.get(view.id);
          const editable = view.schemaVersion <= SMART_VIEW_SCHEMA_VERSION;

          if (isEditing) {
            return (
              <MobileSortableViewItem
                key={view.id}
                view={view}
                index={index}
                label={label}
                editable={editable}
                canDrag={editable && displayedViews.length > 1}
                onReorderKeyDown={handleReorderKeyDown}
              />
            );
          }

          const alertLabel =
            matches && matches.status !== 'ok'
              ? localize(
                  matches.status === 'unsupported-version'
                    ? 'view.upgrade'
                    : matches.status === 'empty-rule'
                      ? 'view.emptyBadge'
                      : 'view.invalid',
                )
              : undefined;

          return (
            <li key={view.id}>
              <Link
                to={mobileViewPath(view.id)}
                className="m-nav-row"
                data-testid="mobile-view-row"
              >
                <span className="m-nav-row-icon" aria-hidden>
                  <Layers2 size={18} strokeWidth={1.65} />
                </span>
                <div className="m-nav-row-body">
                  <div className="m-nav-row-title">{label}</div>
                </div>
                <span className="m-nav-row-trailing">
                  {matches?.status === 'ok' ? (
                    <span className="m-nav-row-count">{matches.items.length}</span>
                  ) : alertLabel ? (
                    <CircleAlert
                      size={15}
                      strokeWidth={1.65}
                      className={
                        matches?.status === 'invalid-rule'
                          ? 'm-view-status-alert is-danger'
                          : 'm-view-status-alert'
                      }
                      aria-label={alertLabel}
                    />
                  ) : null}
                  <ChevronRight
                    aria-hidden
                    size={16}
                    strokeWidth={1.65}
                    className="m-nav-row-chevron"
                  />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    ) : null;

  return (
    <section className="m-section m-nav-section" data-testid="mobile-library-views-section">
      <div className="m-section-title">
        <span>{localize('view.views')}</span>
        {views.length > 0 ? (
          <button
            type="button"
            className={isEditing ? 'm-section-action is-active' : 'm-section-action'}
            data-testid="mobile-views-edit-toggle"
            onClick={() => browsingService.setViewsEditing(!isEditing)}
          >
            {localize(isEditing ? 'common.done' : 'common.edit')}
          </button>
        ) : null}
      </div>

      {isEditing && listContent ? (
        <DragDropProvider
          sensors={SORTABLE_SENSORS}
          plugins={filterSortablePlugins}
          modifiers={modifiers}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        >
          {listContent}
        </DragDropProvider>
      ) : (
        listContent
      )}

      {!isEditing ? (
        <div className={displayedViews.length > 0 ? 'm-nav-list m-view-add-list' : 'm-nav-list'}>
          <Link to={MOBILE_VIEW_NEW_PATH} className="m-nav-row" data-testid="mobile-view-create">
            <span className="m-nav-row-icon" aria-hidden>
              <Plus size={18} strokeWidth={1.7} />
            </span>
            <div className="m-nav-row-body">
              <div className="m-nav-row-title">{localize('view.add')}</div>
            </div>
            <span className="m-nav-row-trailing" aria-hidden>
              <ChevronRight size={16} strokeWidth={1.65} className="m-nav-row-chevron" />
            </span>
          </Link>
        </div>
      ) : null}
    </section>
  );
}
