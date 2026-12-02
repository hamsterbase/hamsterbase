import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { inputBase, input } from '@/base/styles/input';
import { libraryManagementStyles } from '@/initialization/view/shared/styles/libraryManagementStyles';

// 资料库列表只写与 Web 资料库管理不同的部分：空态入口、搜索、SettingsGroup 列表行和不可用诊断条。
export const pickerStyles = {
  EmptyContainer: libraryManagementStyles.EmptyContainer,
  EmptyPrimaryGroup: libraryManagementStyles.EmptyPrimaryGroup,
  EmptySecondarySection: libraryManagementStyles.EmptySecondarySection,
  EmptySectionLabel: libraryManagementStyles.EmptySectionLabel,
  FooterActions: 'flex items-center gap-2',
  Search: 'relative mt-4 flex-none',
  SearchIcon: 'pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint',
  SearchInput: cx(inputBase, input.lg, 'pl-8'),
  List: libraryManagementStyles.List,
  RecentDescription: libraryManagementStyles.ItemEllipsis,
  // 不可用资料库沿用 SettingsGroup 同款外描边与圆角，行末放置次按钮移除，底部用细分隔诊断条展示原因。
  UnavailableItem:
    'relative flex flex-col overflow-hidden rounded-(--hub-radius-card) bg-surface shadow-[var(--hb-control-shadow)]',
  UnavailableHeader: 'flex min-h-16 items-center justify-between gap-3 px-4 py-3',
  UnavailableIdentity: 'flex min-w-0 flex-1 items-center gap-3',
  UnavailableIconFrame:
    'grid size-8 flex-none place-items-center rounded-(--hub-radius-inner) bg-soft text-faint',
  UnavailableCopy: 'flex min-w-0 flex-1 flex-col gap-1',
  UnavailableName: 'text-muted',
  UnavailableDescription: 'text-faint',
  ErrorBar: 'flex items-center gap-2 border-t-[0.5px] border-line bg-surface-alt px-4 py-2.5',
  ErrorIcon: 'flex-none text-danger',
  ErrorText: 'min-w-0 font-ui text-[12px] leading-4 text-danger',
  ErrorAction: 'flex-none',
  NoMatch: cx(font.Ui, 'm-0 py-6 text-center text-muted'),
} as const;
