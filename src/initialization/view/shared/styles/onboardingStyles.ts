import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const onboardingStyles = {
  PageHeader: 'flex w-full items-center justify-between gap-4',
  HeaderActions: 'flex items-center gap-1',
  // 预留 8px 水平裁剪余量，避免滚动容器裁掉卡片的外描边与投影。
  Content: '-mx-2 flex min-h-0 flex-1 flex-col overflow-y-auto px-2',
  // 与表单上边距一致；带箭头的行由 SettingsGroup 提供整行点击。
  ActionGroup: 'mt-6 pb-1',
  Form: 'mt-6 flex flex-col gap-4',
  // 标签与输入框（含密码框包装容器）共用悬停反馈。
  S3Form:
    'hover:[&_[data-form-field]:hover>input]:border-accent hover:[&_[data-form-field]:hover>div]:border-accent',
  // 名称独占一行，与下方两列凭据保持 16px 间距。
  S3FormWithName: '[&>[data-form-field]:first-child]:mb-1',
  Footer: 'flex min-h-8 items-center gap-3',
  FooterActions: 'ml-auto flex items-center gap-2',
  PhraseLabel: 'font-ui text-ui-body font-medium leading-4 text-body',
  PhraseArea: cx(
    font.Ui,
    'min-h-[84px] w-full resize-none rounded-control border border-input-line bg-input px-2.5 py-2 leading-5 text-ink placeholder:text-faint shadow-[var(--hb-panel-shadow)] transition-colors duration-100 hover:border-accent focus:border-accent focus:outline-none aria-invalid:border-danger aria-invalid:hover:border-danger aria-invalid:focus:border-danger',
  ),
  PhraseField: 'mt-4 flex shrink-0 flex-col gap-1.5',
  PhraseError: 'm-0 font-ui text-label leading-4 text-danger',
} as const;
