export const setupStyles = {
  PageLayout:
    'flex min-h-screen items-start justify-center bg-surface-alt px-6 py-[6vh] [:root[data-macos-titlebar=true]_&]:pt-[max(6vh,38px)] text-ink',
  Container:
    'flex h-[min(var(--setup-height,720px),88dvh)] min-h-[540px] w-full max-w-[640px] flex-col overflow-hidden rounded-xl border-[0.5px] border-line bg-surface p-8 shadow-[var(--hb-panel-shadow)]',
  RestoreContainer: '[--setup-height:880px]',
  Header: 'flex min-h-10 flex-none items-center justify-end',
  Content: 'flex min-h-0 flex-1 flex-col',
  Footer: 'relative -mx-8 -mb-8 mt-6 flex-none px-8 py-4',
} as const;
