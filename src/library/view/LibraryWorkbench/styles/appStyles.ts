export const appStyles = {
  Root: 'flex h-screen min-h-[600px] flex-col overflow-hidden bg-canvas font-ui text-ui-body text-ink',
  Frame: 'flex min-h-0 w-full flex-1 overflow-hidden',
  Content: 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
  RouteContent: 'min-h-0 min-w-0 flex-1 overflow-hidden',
  Startup: 'grid min-h-screen place-items-center bg-canvas px-8 font-ui text-[14px] text-body',
} as const;
