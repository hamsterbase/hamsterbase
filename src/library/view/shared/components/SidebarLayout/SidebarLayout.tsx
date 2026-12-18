import { IconButton, ResizeHandle } from '@hamsterbase-modules/ui';
import { PanelLeft } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { SidebarLayoutContext } from '@/library/view/shared/hooks/useSidebarLayout';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useElementWidth } from '@/library/view/shared/hooks/useElementWidth';
import { cx } from '@/base/styles/cx';
import { sidebarLayoutStyles } from '@/library/view/shared/components/SidebarLayout/styles/sidebarLayoutStyles';

export interface SidebarLayoutProps {
  resizeHandleInset?: number;
  sidebar: ReactNode;
  children: ReactNode;
  sidebarLabel: string;
  resizeLabel: string;
  defaultSidebarWidth?: number;
  minSidebarWidth?: number;
  maxSidebarWidth?: number;
  minContentWidth?: number;
  sidebarWidth?: number;
  onSidebarWidthChange?: (width: number) => void;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  className?: string;
  contentClassName?: string;
  sidebarTestId?: string;
  sidebarId?: string;
  /** 窄窗口中侧栏可浮于内容之上；切换路由后收起。 */
  compactNavigationKey?: string;
}

export function SidebarLayout({
  resizeHandleInset = 0,
  sidebar,
  children,
  sidebarLabel,
  resizeLabel,
  defaultSidebarWidth = 260,
  minSidebarWidth = 200,
  maxSidebarWidth = 480,
  minContentWidth = 400,
  sidebarWidth,
  onSidebarWidthChange,
  expanded: controlledExpanded,
  onExpandedChange,
  className,
  contentClassName,
  sidebarTestId,
  sidebarId: providedSidebarId,
  compactNavigationKey,
}: SidebarLayoutProps) {
  const sidebarRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const generatedSidebarId = useId();
  const sidebarId = providedSidebarId ?? generatedSidebarId;
  const [storedWidth, setStoredWidth] = useState(defaultSidebarWidth);
  const [storedExpanded, setStoredExpanded] = useState(false);
  const [containerWidth, observeRoot] = useElementWidth();
  const expanded = controlledExpanded ?? storedExpanded;
  const min = Math.max(0, minSidebarWidth);
  const max = Math.max(min, maxSidebarWidth);
  const available =
    containerWidth === undefined ? max : Math.max(0, containerWidth - minContentWidth);
  const effectiveMax = Math.max(min, Math.min(max, available));
  const width = Math.max(min, Math.min(effectiveMax, sidebarWidth ?? storedWidth));
  // 容器缩窄只影响显示，不覆盖用户保存的宽度与展开状态。
  const compact = compactNavigationKey !== undefined && available < min;
  const [openedAt, setOpenedAt] = useState<string>();
  const compactOpen = compact && openedAt === compactNavigationKey;
  if (openedAt !== undefined && !compactOpen) setOpenedAt(undefined);
  const hidden = compact ? !compactOpen : expanded || available < min;
  // 首次挂载时直接显示侧栏；只有隐藏过之后再出现才播放入场动画。
  const [hasBeenHidden, setHasBeenHidden] = useState(hidden);
  if (hidden && !hasBeenHidden) setHasBeenHidden(true);

  // 侧栏收起时（含外部切换展开阅读），把焦点移到内容区，避免焦点留在已隐藏的侧栏中。
  useLayoutEffect(() => {
    if (hidden && sidebarRef.current?.contains(document.activeElement)) {
      contentRef.current?.focus({ preventScroll: true });
    }
  }, [hidden]);

  return (
    <SidebarLayoutContext.Provider
      value={{
        expanded,
        sidebarId,
        toggleExpanded: () => {
          setStoredExpanded(!expanded);
          onExpandedChange?.(!expanded);
        },
      }}
    >
      <div
        ref={observeRoot}
        data-sidebar-hidden={hidden && !compact}
        className={cx(sidebarLayoutStyles.Root, compact && 'relative', className)}
        onKeyDown={(event) => {
          if (compactOpen && event.key === 'Escape') setOpenedAt(undefined);
        }}
      >
        {compact && (
          <div className="flex w-10 shrink-0 justify-center pt-2">
            <IconButton
              variant="ghost"
              aria-label={localize('library.toggleSidebar')}
              aria-expanded={compactOpen}
              aria-controls={sidebarId}
              onClick={() => setOpenedAt(compactOpen ? undefined : compactNavigationKey)}
            >
              <PanelLeft size={18} aria-hidden />
            </IconButton>
          </div>
        )}
        {compactOpen && (
          <button
            type="button"
            className="absolute inset-y-0 right-0 left-10 z-20 bg-overlay"
            aria-label={localize('common.close')}
            onClick={() => setOpenedAt(undefined)}
          />
        )}
        <aside
          ref={sidebarRef}
          id={sidebarId}
          aria-label={sidebarLabel}
          aria-hidden={hidden}
          inert={hidden}
          data-testid={sidebarTestId}
          data-collapsed={hidden}
          className={cx(
            sidebarLayoutStyles.Sidebar,
            compact && '!absolute inset-y-0 left-10 z-30 shadow-md',
          )}
          style={{ width: hidden ? 0 : width, visibility: hidden ? 'hidden' : 'visible' }}
        >
          <div className={sidebarLayoutStyles.Clip}>
            <div
              className={sidebarLayoutStyles.Inner}
              data-entering={hasBeenHidden && !hidden}
              style={{ width }}
            >
              {sidebar}
            </div>
          </div>
          {!hidden && !compact && (
            <ResizeHandle
              inset={resizeHandleInset}
              showDivider={false}
              label={resizeLabel}
              controls={sidebarId}
              value={width}
              min={min}
              max={effectiveMax}
              defaultValue={defaultSidebarWidth}
              onChange={(nextWidth) => {
                setStoredWidth(nextWidth);
                onSidebarWidthChange?.(nextWidth);
              }}
            />
          )}
        </aside>
        <section
          ref={contentRef}
          inert={compactOpen}
          tabIndex={-1}
          className={cx(sidebarLayoutStyles.Content, contentClassName)}
        >
          {children}
        </section>
      </div>
    </SidebarLayoutContext.Provider>
  );
}
