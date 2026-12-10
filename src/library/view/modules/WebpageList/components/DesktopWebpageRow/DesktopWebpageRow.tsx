import { Star } from 'lucide-react';
import { WebpageKindIcon } from '@/base/react/webpage-import/WebpageKindIcon/WebpageKindIcon';
import { useCallback, useRef, useState } from 'react';
import { Menu } from '@hamsterbase/ui';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { useMenu } from '@/library/view/shared/hooks/useMenu';
import { menuStyles } from '@/library/view/shared/styles/menuStyles';
import type { PreparedTextWithSegments } from '@chenglou/pretext';
import type { RowComponentProps } from 'react-window';
import { localize } from '@/base/locales/nls';
import type { CatalogEntry } from '@/core/documentModels';
import { webpageDomain } from '@/core/filter/webpageRules';
import { cx } from '@/base/styles/cx';
import { listStyles } from '@/library/view/modules/WebpageList/styles/listStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';

export function DesktopWebpageRow({
  ariaAttributes,
  dateFormatter,
  index,
  listFocused,
  onSelect,
  rows,
  selectedId,
  style,
}: RowComponentProps<DesktopWebpageRowProps>) {
  const [anchor, setAnchor] = useState<{ x: number; y: number }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const pendingOpen = useRef<(() => void) | undefined>(undefined);
  const bindTrigger = useCallback((element: HTMLButtonElement | null) => {
    trigger.current = element;
    return () => {
      trigger.current = null;
      pendingOpen.current?.();
      pendingOpen.current = undefined;
    };
  }, []);
  const row = rows[index]!;

  const { webpage } = row;
  const menu = useMenu(desktopMenus.webpageActions, { webpage, row: true });
  const selected = webpage.id === selectedId;
  return (
    <div {...ariaAttributes} className={listStyles.ItemRow} style={style}>
      <button
        ref={bindTrigger}
        onContextMenu={(event) => {
          event.preventDefault();
          pendingOpen.current?.();
          pendingOpen.current = undefined;
          const rect = event.currentTarget.getBoundingClientRect();
          const containerRect = event.currentTarget.parentElement?.getBoundingClientRect() ?? rect;
          const next = {
            x: event.clientX ? event.clientX - containerRect.left : 12,
            y: event.clientY ? event.clientY - containerRect.top : containerRect.height,
          };
          // 右键按下触发 contextmenu 后，松开时的 pointerup 会触发 popover="auto" 轻关闭；
          // 右键仍处于按下状态时等 pointerup 结束后再打开菜单，键盘唤起或抬起后触发则立即打开。
          if ((event.buttons & 2) !== 0) {
            let frame: number | undefined;
            const cleanup = () => {
              window.removeEventListener('pointerup', onRelease, true);
              window.removeEventListener('pointercancel', cleanup, true);
              if (frame !== undefined) cancelAnimationFrame(frame);
              if (pendingOpen.current === cleanup) pendingOpen.current = undefined;
            };
            const onRelease = () => {
              window.removeEventListener('pointerup', onRelease, true);
              window.removeEventListener('pointercancel', cleanup, true);
              frame = requestAnimationFrame(() => {
                frame = undefined;
                if (pendingOpen.current === cleanup) pendingOpen.current = undefined;
                setAnchor(next);
              });
            };
            pendingOpen.current = cleanup;
            window.addEventListener('pointerup', onRelease, { once: true, capture: true });
            window.addEventListener('pointercancel', cleanup, { once: true, capture: true });
          } else {
            setAnchor(next);
          }
        }}
        className={cx(
          listStyles.Item,
          selected
            ? listFocused
              ? listStyles.ItemSelectedFocused
              : listStyles.ItemSelected
            : listStyles.ItemRest,
        )}
        type="button"
        aria-current={selected ? 'true' : undefined}
        data-webpage-list-item=""
        data-testid={desktopTestIds.webpageItem}
        onClick={() => onSelect(webpage.id)}
        tabIndex={-1}
      >
        <span
          className={cx(
            listStyles.ItemTitle,
            webpage.isRead && !selected ? listStyles.ItemTitleMuted : listStyles.ItemTitleInk,
          )}
          title={webpage.title}
        >
          {webpage.isOpened ? null : <span className={listStyles.UnopenedDot} aria-hidden />}
          {webpage.title}
        </span>
        <span className={listStyles.ItemMeta}>
          <WebpageKindIcon fileType={webpage.fileType} size={11} strokeWidth={1.5} />
          <span className={listStyles.ItemDomain}>
            {webpageDomain(webpage.url) || localize('library.localSnapshot')}
          </span>
          <span className={listStyles.ItemMetaTrail}>
            {webpage.isFavorite ? (
              <Star
                aria-hidden
                size={10.5}
                strokeWidth={1.7}
                fill="currentColor"
                className={listStyles.FavoriteIcon}
              />
            ) : null}
            <span className={listStyles.ItemDate}>{dateFormatter.format(webpage.importedAt)}</span>
          </span>
        </span>
      </button>
      {anchor ? (
        <Menu
          items={menu}
          size="small"
          className={menuStyles.Library}
          aria-label={localize('webpage.actions')}
          open
          onOpenChange={(open) => {
            if (!open) setAnchor(undefined);
          }}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label={localize('webpage.actions')}
            className="pointer-events-none absolute size-0 border-0 p-0"
            style={{ left: anchor.x, top: anchor.y }}
            onFocus={() => trigger.current?.focus({ preventScroll: true })}
          />
        </Menu>
      ) : null}
    </div>
  );
}

interface DesktopWebpageListRow {
  readonly preparedTitle: PreparedTextWithSegments;
  readonly webpage: CatalogEntry;
}

export interface DesktopWebpageRowProps {
  readonly dateFormatter: Intl.DateTimeFormat;
  readonly listFocused: boolean;
  readonly onSelect: (webpageId: string) => void;
  readonly rows: readonly DesktopWebpageListRow[];
  readonly selectedId?: string;
  readonly titleWidth: number;
}
