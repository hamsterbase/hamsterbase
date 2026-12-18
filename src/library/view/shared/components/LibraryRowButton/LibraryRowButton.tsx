import { Menu, type MenuItem } from '@hamsterbase-modules/ui';
import { useCallback, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { menuStyles } from '@/library/view/shared/styles/menuStyles';

type LibraryRowButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'type' | 'onContextMenu'> & {
  readonly menuItems: readonly MenuItem[];
  readonly menuLabel: string;
};

export function LibraryRowButton({ menuItems, menuLabel, ...props }: LibraryRowButtonProps) {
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

  return (
    <>
      <button
        {...props}
        ref={bindTrigger}
        type="button"
        onContextMenu={(event) => {
          event.preventDefault();
          pendingOpen.current?.();
          pendingOpen.current = undefined;
          const container = event.currentTarget.parentElement ?? event.currentTarget;
          const rect = container.getBoundingClientRect();
          const next = {
            x: event.clientX ? event.clientX - rect.left : 12,
            y: event.clientY ? event.clientY - rect.top : rect.height,
          };
          // 部分浏览器在右键按下时就发出 contextmenu，需等松开后的轻关闭事件结束再显示菜单。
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
      />
      {anchor ? (
        <Menu
          items={menuItems}
          size="small"
          className={menuStyles.Library}
          aria-label={menuLabel}
          open
          onOpenChange={(open) => {
            if (!open) setAnchor(undefined);
          }}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label={menuLabel}
            className="pointer-events-none absolute size-0 border-0 p-0"
            style={{ left: anchor.x, top: anchor.y }}
            onFocus={() => trigger.current?.focus({ preventScroll: true })}
          />
        </Menu>
      ) : null}
    </>
  );
}
