const sidebarItem =
  'my-px flex h-7 w-full flex-none items-center gap-1.5 rounded-lg border-0 pl-2 pr-[9px] text-left font-ui text-[13px] font-medium leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&>svg]:size-3.5 [&>svg]:shrink-0';
const sidebarItemActive =
  'bg-[var(--hb-sidebar-selected)] text-[var(--hb-sidebar-ink)] hover:bg-[var(--hb-sidebar-selected)]';
const sidebarItemRest =
  'bg-transparent text-[var(--hb-sidebar-muted)] hover:bg-[var(--hb-sidebar-hover)] hover:text-[var(--hb-sidebar-ink)]';

export const sidebarStyles = {
  NavItem: sidebarItem,
  NavItemRest: sidebarItemRest,
  NavItemActive: sidebarItemActive,
  NavLabel: 'min-w-0 flex-1 truncate leading-5',
  NavCount:
    'ml-auto min-w-4 text-center font-ui text-[12px] font-normal leading-4 tabular-nums text-muted',
} as const;
