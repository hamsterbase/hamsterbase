import { clsx } from 'clsx/lite';
import { focusRing } from '../../utils/focus';

export const sidebarGroupStyles = {
  Root: 'group/sidebar-group flex min-w-0 flex-col font-sans',
  Header: 'flex h-7 shrink-0 items-center justify-between gap-1 ps-2 pe-1 text-hub-sm font-medium leading-4 text-hub-fg-muted',
  HeaderTitle: 'min-w-0 truncate',
  TitleAction: 'text-hub-fg-faint enabled:hover:text-hub-fg-title [&_svg]:scale-92',
  TitleActionAutoHide: clsx(
    'opacity-0 transition-[opacity,color,background-color] duration-(--hub-duration-fast) motion-reduce:transition-none',
    'group-hover/sidebar-group:opacity-100 group-focus-within/sidebar-group:opacity-100 focus-visible:opacity-100',
    '[@media(hover:none)]:opacity-100',
  ),
  Empty: 'm-0 px-2 py-1 text-hub-sm leading-4 text-hub-fg-faint',
  Item: clsx(
    'mb-px box-border flex h-7 w-full flex-none items-center gap-1.5 rounded-(--hub-radius-md)',
    'border-0 py-0 pl-2 pr-[9px] text-left font-sans text-hub-md font-medium leading-4 no-underline',
    'transition-colors duration-(--hub-duration-normal) motion-reduce:transition-none',
    '[&>svg]:size-4 [&>svg]:shrink-0 focus-visible:-outline-offset-1', focusRing,
    'disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-50',
  ),
  Sortable: clsx(
    'relative data-[dragging=true]:opacity-50',
    'data-[drop-edge]:after:pointer-events-none data-[drop-edge]:after:absolute data-[drop-edge]:after:inset-x-2 data-[drop-edge]:after:content-[""]',
    'data-[drop-edge]:after:h-0.5 data-[drop-edge]:after:bg-hub-focus-ring',
    'data-[drop-edge=top]:after:top-0 data-[drop-edge=bottom]:after:bottom-0',
  ),
  Active: 'bg-hub-bg-emphasized text-hub-fg-title hover:bg-hub-bg-emphasized',
  Rest: 'bg-transparent text-hub-fg-secondary hover:bg-hub-bg-hover-soft hover:text-hub-fg-title',
  Label: 'min-w-0 flex-1 truncate leading-5',
  Trailing: 'shrink-0 text-hub-sm text-hub-fg-secondary',
  Compound: 'relative',
  DefaultCompound: '[&>[data-sidebar-control]>svg]:size-4 [&>[data-sidebar-control]>svg]:shrink-0',
  Control: clsx(
    'flex h-full min-w-0 flex-1 items-center gap-1.5 border-0 bg-transparent p-0 text-left text-inherit no-underline',
    focusRing,
  ),
  MenuAnchor: 'pointer-events-none absolute size-0 border-0 p-0',
} as const;
