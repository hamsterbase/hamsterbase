import { clsx } from 'clsx/lite';
import { dialogPanelBase } from '../Dialog/styles';

export const confirmDialogStyles = {
  Layer: clsx(
    'fixed inset-0 z-(--hub-z-modal) grid grid-rows-[1fr_auto_2fr] justify-items-center',
    'bg-hub-bg-overlay px-4',
  ),
  Panel: clsx(
    dialogPanelBase,
    'row-start-2 w-[480px] max-h-[calc(100dvh-32px)] gap-2.5 overflow-auto rounded-hub-lg p-5',
  ),
  Title: 'm-0 font-sans text-hub-xl font-semibold leading-6 text-hub-fg-title',
  Description: 'm-0 font-sans text-hub-md leading-5 text-hub-fg-muted break-words',
  Error: 'm-0 font-sans text-hub-sm leading-4 text-hub-error-solid',
  Footer: 'mt-3 flex flex-wrap items-center justify-end gap-2',
} as const;
