import { contentPanel } from '@/library/view/shared/styles/contentPanel';
import { cx } from '@/base/styles/cx';
import { motion } from '@/base/styles/motion';
import { typography as font } from '@/base/styles/typography';

export const settingsStyles = {
  Root: 'flex h-full min-h-0 flex-col overflow-hidden',
  Body: 'flex min-h-0 flex-1 bg-surface',
  Sidebar: cx('w-[244px] min-h-0 flex-none overflow-hidden bg-surface-alt', motion.panelTransition),
  SidebarInner: 'flex h-full min-h-0 flex-col pt-2 [:root[data-macos-titlebar=true]_&]:pt-0',
  Navigation: 'flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-2 pt-3',
  NavigationHeader: 'flex h-[44.5px] flex-none items-center pl-3 pr-2',
  Back: 'inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-transparent pl-1.5 pr-3 font-ui text-[13px] font-medium leading-none text-muted no-underline transition-colors hover:bg-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
  NavigationGroup: 'hb-settings-navigation',
  Content: cx(
    'relative my-2 [:root[data-macos-titlebar=true]_&]:mt-0 mr-2 min-h-0 min-w-0 flex-1 overflow-y-auto',
    contentPanel,
  ),
  ContentInner: 'mx-auto flex w-[calc(100%-80px)] max-w-[640px] flex-col gap-8 pb-16 pt-16',
  PageHeader: 'flex flex-col gap-1 px-4',
  Title: cx('m-0', font.PageTitle, 'text-ink'),
  /** 设置项中打开官网的次要外链按钮。 */
  ExternalLink:
    'inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-surface px-2.5 font-ui text-label font-medium text-body no-underline shadow-[var(--hb-control-shadow)] transition-colors hover:bg-control-hover focus-visible:outline-1 focus-visible:outline-accent',
} as const;
