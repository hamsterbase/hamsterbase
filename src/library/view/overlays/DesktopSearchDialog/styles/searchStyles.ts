export const searchStyles = {
  Layer: 'fixed inset-0 flex items-start justify-center px-4 pb-4 pt-[13vh]',
  Panel:
    'flex max-h-[min(450px,calc(100dvh-13vh-16px))] w-full max-w-[720px] flex-col overflow-hidden rounded-panel border-(length:--hub-hairline) border-(--hb-menu-border) bg-surface font-menu text-(--hb-menu-ink) shadow-[var(--hb-compact-dialog-shadow)] [animation:hb-fade-in_150ms_ease-out] motion-reduce:animate-none',
  InputBar: 'shrink-0 px-1.5 pt-1.5',
  Input:
    'block h-10 w-full border-0 bg-transparent px-3 py-0 text-ui-body text-(--hb-menu-ink) caret-accent placeholder:text-(--hb-menu-faint)',
  List: 'min-h-0 flex-1 overflow-y-auto p-1.5',
  Section: 'truncate px-3 py-2 text-label font-medium leading-[14px] text-(--hb-menu-muted)',
  Result:
    "relative isolate flex h-[46px] cursor-default select-none items-center gap-2 px-3 text-ui-body font-[450] before:absolute before:inset-x-0 before:inset-y-0.5 before:-z-10 before:rounded-control before:content-['']",
  ResultActive: 'text-(--hb-menu-active-ink) before:bg-(--hb-menu-highlight)',
  ResultIcon: 'size-4 shrink-0 text-(--hb-menu-muted)',
  ResultTitle: 'min-w-0 truncate',
  Snippet: 'block truncate text-label text-(--hb-menu-muted)',
  ResultMeta: 'ml-1 min-w-0 max-w-[40%] shrink-0 truncate text-(--hb-menu-faint)',
  Empty: 'flex h-[46px] items-center px-3 text-ui-body font-[450] text-(--hb-menu-muted)',
  ShortcutBar:
    'flex h-[35px] shrink-0 items-center gap-1.5 border-t-(length:--hub-hairline) border-(--hb-menu-border) px-1',
  Shortcut: 'flex h-6 items-center gap-1.5 px-2 text-label font-medium',
  ShortcutEnd: 'ml-auto',
  Keys: 'flex items-center gap-[3px]',
  Key: 'inline-grid h-[17px] min-w-[18px] place-items-center rounded-[4px] border-(length:--hub-hairline) border-(--hb-menu-border) p-0.5 font-menu text-detail font-medium leading-none text-(--hb-menu-muted)',
} as const;
