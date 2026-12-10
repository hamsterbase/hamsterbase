import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';

export const libraryManagementStyles = {
  // 向卡片外扩 8px 裁剪边界（落在容器 32px 内边距内），避免 SettingsGroup 的外描边与阴影被裁切。
  Surface: 'relative -mx-2 flex min-h-0 flex-1 flex-col overflow-hidden px-2',
  Loading: cx(font.Ui, 'm-auto flex items-center gap-2 text-muted'),
  // Web 与桌面端共用左对齐的空态卡片入口结构。
  EmptyContainer: 'flex min-h-0 flex-1 flex-col',
  EmptyPrimaryGroup: onboardingStyles.ActionGroup,
  EmptySecondarySection: 'mt-5 flex flex-col gap-2 pb-2',
  EmptySectionLabel: cx(font.UiSmall, 'm-0 font-medium text-muted'),
  EmptySecondaryCard: 'rounded-(--hub-radius-card) bg-surface shadow-[var(--hb-control-shadow)]',
  EmptySecondaryRowWrap: 'relative',
  // 两个独立分组拼成一张卡片：去掉各自的卡片外观，相接处不留圆角（覆盖整行点击行的首尾圆角）。
  EmptySecondaryRowFirst:
    '[&>div>div]:!rounded-b-none [&>div>div]:bg-transparent [&>div>div]:shadow-none',
  EmptySecondaryRowLast:
    '[&>div>div]:!rounded-t-none [&>div>div]:bg-transparent [&>div>div]:shadow-none',
  Actions: 'flex w-full items-center justify-between gap-4',
  Error: cx(
    font.UiSmall,
    'mt-3 rounded-[10px] border-[0.5px] border-line bg-surface-alt px-3.5 py-2.5 text-danger',
  ),
  Configured: 'flex min-h-0 flex-1 w-full flex-col',
  // 预留水平与底部投影空间，避免 SettingsGroup 卡片外描边被滚动容器裁切。
  List: '-mx-2 mt-6 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-2 pt-0.5',
  ItemEllipsis: 'block truncate',
  ItemName:
    'overflow-hidden text-ellipsis whitespace-nowrap font-ui text-[13px] font-medium leading-5 text-ink transition-colors duration-100',
  ItemDescription:
    'overflow-hidden text-ellipsis whitespace-nowrap font-ui text-[12px] leading-4 text-muted transition-colors duration-100',
} as const;
