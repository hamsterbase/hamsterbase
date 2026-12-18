import { clsx } from 'clsx/lite';

export const settingsRoot = 'min-w-0 font-sans text-hub-md';

export const settingsInlineLink = clsx(
  '[&_a]:text-hub-fg-title [&_a]:no-underline [&_a:not([data-external-link]):hover]:underline',
  '[&_a[data-external-link]]:-ms-0.75 [&_a[data-external-link]]:rounded-(--hub-radius-md)',
  '[&_a[data-external-link]]:px-1 [&_a[data-external-link]]:py-px',
  '[&_a[data-external-link]:hover]:bg-hub-bg-muted',
  "[&_a[data-external-link]]:after:ms-1 [&_a[data-external-link]]:after:content-['↗'_/_'']",
);

export const settingsSectionStyles = {
  Header: 'mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 ps-4',
  HeaderText: 'flex min-w-0 flex-1 basis-40 flex-col gap-0.5 wrap-anywhere',
  Title: 'm-0 text-hub-xl leading-5.75 font-medium text-hub-fg-title',
  Subtitle: clsx('text-hub-md leading-5.5 font-[450] text-hub-fg-muted', settingsInlineLink),
  Action: 'ms-auto flex min-w-0 max-w-full flex-none items-center',
  Body: 'flex min-w-0 flex-col gap-6',
} as const;
