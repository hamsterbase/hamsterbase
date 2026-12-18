export const formStyles = {
  Root: 'm-0 grid min-w-0 grid-cols-[repeat(24,minmax(0,1fr))] gap-3 font-sans text-hub-md',
  Field: 'flex min-w-0 flex-col gap-1.5 [&>label]:order-first [&>p:not([role=alert])]:order-first',
  Label: 'text-hub-md font-medium leading-4 text-hub-fg-control',
  Description: 'm-0 text-hub-sm font-[450] leading-4 text-hub-fg-muted',
  Error: 'm-0 text-hub-sm leading-4 text-hub-error-solid',
  Footer: 'col-span-full flex flex-wrap items-center justify-end gap-2',
} as const;
