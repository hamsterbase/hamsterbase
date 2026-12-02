export const contentStyles = {
  Root: 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface',
  Body: '@container/details relative flex min-h-0 min-w-0 flex-1 overflow-hidden',
  Main: 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
  Header:
    'relative grid h-11 min-h-11 flex-none grid-cols-[1fr_auto_1fr] items-center gap-2 bg-surface px-[18px]',
  ExpandControl: 'justify-self-start shrink-0',
  CenterControl: 'justify-self-center shrink-0',
  ExpandIcon: 'rotate-90',
  ExpandButton:
    'grid size-7 place-items-center rounded-full border-0 bg-transparent text-muted hover:bg-soft hover:text-ink',
  Actions: 'justify-self-end flex shrink-0 items-center gap-1',
  ActionDivider: 'mx-1 h-3.5 w-px shrink-0 bg-line',
  View: 'min-h-0 flex-1 overflow-hidden',
  HiddenView: 'hidden',
} as const;
