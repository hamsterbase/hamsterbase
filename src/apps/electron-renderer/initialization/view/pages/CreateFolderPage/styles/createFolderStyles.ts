import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';

export const createFolderStyles = {
  LocationRow: 'flex min-w-0 items-center gap-2',
  // 只读路径框与输入框同高、同圆角，用浅灰底表示不可直接编辑。
  LocationValue: cx(
    font.Ui,
    'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-control border border-input-line bg-soft px-2.5 text-body',
  ),
  LocationIcon: 'shrink-0 text-muted',
  LocationText: 'min-w-0 truncate',
  LocationPlaceholder: 'min-w-0 truncate text-faint',
  Note: cx(font.UiSmall, 'm-0 rounded-control bg-soft px-3 py-2 text-muted'),
  SyncModeGroup: onboardingStyles.ActionGroup,
} as const;
