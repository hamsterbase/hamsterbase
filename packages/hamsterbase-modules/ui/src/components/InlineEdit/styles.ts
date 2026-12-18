import { clsx } from 'clsx/lite';

const frame = clsx(
  'my-0 mx-[calc(var(--spacing,0.25rem)*-1.5-1px)]! box-border min-w-0',
  'rounded-(--hub-radius-inner) border border-solid px-1.5 py-0.5',
);
const layer = 'col-start-1 row-start-1 min-h-0 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]';

export const inlineEditStyles = {
  Root: 'min-w-0',
  Row: clsx(frame, 'hub-inline-edit-row cursor-text border-transparent [overflow-wrap:anywhere]'),
  Trigger: 'hub-inline-edit-trigger whitespace-pre-wrap',
  TriggerEmpty: 'block w-full',
  TriggerEmptyInline: 'inline-block min-w-4',
  TriggerLinePlaceholder: 'hub-inline-edit-line-placeholder',
  Text: 'font-sans text-hub-md leading-5 font-normal text-hub-fg-title',
  Placeholder: 'text-hub-fg-faint',
  Editor: clsx(frame, 'grid grid-rows-[minmax(0,1fr)] bg-transparent'),
  Transparent: 'border-transparent',
  Invalid: 'border-hub-error-solid focus-within:border-hub-error-solid',
  Mirror: clsx(layer, 'pointer-events-none invisible overflow-hidden'),
  Textarea: clsx(
    layer,
    'm-0 block h-full w-full resize-none overflow-y-auto border-0 bg-transparent p-0 outline-none',
    'placeholder:text-hub-fg-faint',
  ),
  Error: 'm-0 mt-2 font-sans text-hub-xs leading-4 text-hub-error-solid',
} as const;
