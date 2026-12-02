import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

// 选库窗口各页共用的样式，容器、标题和底栏沿用 Web 资料库管理。
export const folderSetupStyles = {
  Form: 'mt-6 flex flex-col gap-5',
  Field: 'flex flex-col gap-1.5',
  // 与表单组件的标签同字号、同字重。
  Label: 'font-ui text-ui-body font-medium leading-4 text-body',
  Hint: cx(font.UiSmall, 'm-0 text-muted'),
} as const;
