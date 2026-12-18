import { RestrictToVerticalAxis } from '@dnd-kit/abstract/modifiers';
import { Accessibility } from '@dnd-kit/dom';
import { RestrictToElement } from '@dnd-kit/dom/modifiers';
import { DragDropProvider, PointerSensor, type DragDropEventHandlers } from '@dnd-kit/react';
import { isSortable } from '@dnd-kit/react/sortable';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  IPreferencesService,
  type ReaderToolScene,
} from '@/platform/preferences/common/preferencesService';
import type { MobileReaderTool } from '../../MobileReaderTools';
import { arrangeReaderTools, READER_TOOLBAR_SLOTS } from '../../readerToolLayout';
import { MobileReaderToolsDivider } from '../MobileReaderToolsDivider/MobileReaderToolsDivider';
import { MobileSortableReaderTool } from '../MobileSortableReaderTool/MobileSortableReaderTool';
import { RestrictToRange, type DragRange } from './restrictToRange';

const DIVIDER = '|';

// 仅绑定专用拖拽手柄且已设置 touch-action: none，触屏无需长按延迟即可即时起拖。
const SORTABLE_SENSORS = [PointerSensor.configure({ activationConstraints: () => undefined })];

function withoutAccessibility<T>(defaults: readonly T[]): T[] {
  return defaults.filter((plugin) => plugin !== Accessibility);
}

function entries(layout: ReturnType<typeof arrangeReaderTools>) {
  const others = layout.rest.filter((tool) => !tool.overflowOnly);
  return [...layout.pinned.map((tool) => tool.id), DIVIDER, ...others.map((tool) => tool.id)];
}

/** 移动一项；分割线以上超过上限时不允许移动。 */
function move(ids: readonly string[], from: number, to: number): string[] | undefined {
  const next = ids.slice();
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return undefined;
  next.splice(to, 0, moved);
  return next.indexOf(DIVIDER) > READER_TOOLBAR_SLOTS ? undefined : next;
}

/**
 * 拖动开始时按上限算出可拖动的纵向区间：分割线最多拖到第 N 个工具之后；
 * 工具栏已满时，分割线以下的工具不能拖过分割线。
 */
function dragRange(list: HTMLElement | null, ids: readonly string[], source: string) {
  const rows = Array.from(list?.children ?? [], (row) => row.getBoundingClientRect());
  const divider = ids.indexOf(DIVIDER);
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (!first || !last) return undefined;
  if (source === DIVIDER) {
    const limit = rows[Math.min(READER_TOOLBAR_SLOTS, rows.length - 1)];
    return limit && { top: first.top, bottom: limit.bottom };
  }
  const line = rows[divider];
  if (divider >= READER_TOOLBAR_SLOTS && ids.indexOf(source) > divider && line) {
    return { top: line.bottom, bottom: last.bottom };
  }
  return undefined;
}

/** 阅读页工具栏配置：拖动排序，分割线以上常驻底栏，以下收在更多中；设置只存本机。 */
export function MobileReaderToolsSheet({
  open,
  scene,
  tools,
  onClose,
}: {
  readonly open: boolean;
  readonly scene: ReaderToolScene;
  readonly tools: readonly MobileReaderTool[];
  readonly onClose: () => void;
}) {
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeReaderTools);
  const [pending, setPending] = useState<readonly string[]>();
  const dragOrder = useRef<readonly string[]>(undefined);
  const range = useRef<DragRange>(undefined);
  const listRef = useRef<HTMLUListElement>(null);
  const modifiers = useMemo(
    () => [
      RestrictToVerticalAxis,
      RestrictToElement.configure({ element: () => listRef.current }),
      RestrictToRange.configure({ range: () => range.current }),
    ],
    [],
  );

  const customized = preferences.readerTools(scene);
  const saved = entries(arrangeReaderTools(tools, customized));
  const ids = pending ?? saved;
  const visible = ids.indexOf(DIVIDER);

  const commit = (next: readonly string[]) => {
    const isDefault = next.join() === entries(arrangeReaderTools(tools, undefined)).join();
    preferences.setReaderTools(
      scene,
      isDefault
        ? undefined
        : { order: next.filter((id) => id !== DIVIDER), visible: next.indexOf(DIVIDER) },
    );
  };

  const handleDragOver: DragDropEventHandlers['onDragOver'] = (event) => {
    // 顺序由 React 受控重排驱动，禁止拖拽插件直接挪动受管 DOM 节点。
    event.preventDefault();
    const { source, target } = event.operation;
    if (!isSortable(source) || !isSortable(target) || source.id === target.id) return;
    const current = dragOrder.current ?? ids;
    const from = current.indexOf(String(source.id));
    const to = current.indexOf(String(target.id));
    const next = from === -1 || to === -1 ? undefined : move(current, from, to);
    if (!next) return;
    dragOrder.current = next;
    setPending(next);
  };

  const handleDragEnd: DragDropEventHandlers['onDragEnd'] = (event) => {
    const final = dragOrder.current;
    dragOrder.current = undefined;
    range.current = undefined;
    if (!event.canceled && final && final.join() !== saved.join()) commit(final);
    setPending(undefined);
  };

  const handleReorderKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const to = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : -1;
    const next = to < 0 || to >= ids.length ? undefined : move(ids, index, to);
    if (!next) return;
    event.preventDefault();
    commit(next);
  };

  return (
    <Sheet
      open={open}
      title={localize('mobile.readerToolsCustomize')}
      closeLabel={localize('common.close')}
      onClose={onClose}
      panelClassName="m-reader-tools-sheet"
      data-testid="mobile-reader-tools-sheet"
      action={
        customized && (
          <button
            type="button"
            className="m-section-action"
            onClick={() => preferences.setReaderTools(scene, undefined)}
          >
            {localize('mobile.readerToolsReset')}
          </button>
        )
      }
    >
      <DragDropProvider
        sensors={SORTABLE_SENSORS}
        plugins={withoutAccessibility}
        modifiers={modifiers}
        onDragStart={(event) => {
          dragOrder.current = ids;
          range.current = dragRange(listRef.current, ids, String(event.operation.source?.id));
        }}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
      >
        <ul ref={listRef} className="m-nav-list" data-testid="mobile-reader-tools-list">
          {ids.map((id, index) => {
            const tool = tools.find((item) => item.id === id);
            if (!tool) {
              return (
                <MobileReaderToolsDivider
                  key={id}
                  id={id}
                  index={index}
                  label={localize('mobile.readerToolsDivider', {
                    count: visible,
                    max: READER_TOOLBAR_SLOTS,
                  })}
                  handleLabel={localize('mobile.readerToolsMoveDivider')}
                  onReorderKeyDown={handleReorderKeyDown}
                />
              );
            }
            const name = tool.name ?? tool.label;
            return (
              <MobileSortableReaderTool
                key={id}
                id={id}
                index={index}
                label={name}
                icon={tool.icon}
                handleLabel={localize('mobile.readerToolsReorder', { name })}
                onReorderKeyDown={handleReorderKeyDown}
              />
            );
          })}
        </ul>
      </DragDropProvider>
      <p className="m-field-hint">
        {localize('mobile.readerToolsHint', { max: READER_TOOLBAR_SLOTS })}
      </p>
    </Sheet>
  );
}
