import { cx } from '@/base/styles/cx';
import { surfaceShadow } from '@/base/styles/surfaceShadow';

export const primarySidebarStyles = {
  ResizableInner: 'flex h-full min-h-0 w-full flex-col',
  Import:
    'mt-2 [:root[data-macos-titlebar=true]_&]:mt-0 flex h-11 flex-none items-center gap-2 px-3',
  LibraryMenuTrigger:
    'flex h-7 min-w-0 shrink items-center gap-1.5 rounded-[10px] border-0 bg-transparent pl-[5px] pr-[9px] text-left text-[var(--hb-sidebar-heading)] hover:bg-[var(--hb-sidebar-hover)] aria-expanded:bg-[var(--hb-sidebar-hover)] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent',
  LibraryName: 'min-w-0 truncate font-ui text-[13px] font-[550] leading-[23px]',
  LibraryIcon: 'size-5 shrink-0 text-[var(--hb-sidebar-muted)]',
  LibraryChevron: 'size-2 shrink-0 text-[var(--hb-sidebar-muted)]',
  HeaderActions: 'ml-auto flex shrink-0 items-center gap-1',
  HeaderButton: cx(
    'grid size-7 shrink-0 place-items-center rounded-full border-[0.5px] border-transparent bg-surface text-ink transition-colors hover:bg-selected focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50',
    surfaceShadow,
  ),
  Navigation: '-mt-[5.5px] mb-0.5 flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-[26px]',
} as const;
