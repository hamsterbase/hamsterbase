import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

// 选库窗口各页共用的样式，容器、标题和底栏沿用 Web 资料库管理。
export const folderSetupStyles = {
  Form: 'mt-6 flex flex-col gap-5',
  Field: 'flex flex-col gap-1.5',
  // 与表单组件的标签同字号、同字重。
  Label: 'font-ui text-ui-body font-medium leading-4 text-body',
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
  FieldError: 'm-0 font-ui text-label leading-4 text-danger',
} as const;
