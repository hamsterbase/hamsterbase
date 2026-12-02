import { clsx } from 'clsx/lite';
import { buttonStyles } from '../Button/styles';
import { settingsInlineLink } from '../SettingsSection/styles';
import { focusRing } from '../../utils/focus';

export const settingsGroupStyles = {
  Title: 'm-0 mb-3 ps-4 text-hub-md leading-[normal] font-medium wrap-anywhere text-hub-fg-control',
  Card: 'rounded-(--hub-radius-card) bg-hub-bg-panel shadow-hub-sm',
  Row: 'relative box-border flex flex-wrap items-center justify-between gap-3 p-4 [&:last-child>[data-divider]]:hidden',
  StandardRow: 'min-h-16',
  CompactRow: 'min-h-15',
  // 链接和带箭头的按钮整行可点击：悬停高亮整行，键盘焦点框画在行上。
  ActionRow: clsx(
    'first:rounded-t-(--hub-radius-card) last:rounded-b-(--hub-radius-card) hover:bg-hub-bg-hover',
    'has-[>div>a:focus-visible]:outline-1 has-[>div>a:focus-visible]:outline-solid has-[>div>a:focus-visible]:outline-hub-focus-ring',
    'has-[>div>button:focus-visible]:outline-1 has-[>div>button:focus-visible]:outline-solid has-[>div>button:focus-visible]:outline-hub-focus-ring',
  ),
  RowContent: 'flex min-w-0 flex-1 items-center gap-3',
  Body: 'flex min-w-0 flex-1 flex-col wrap-anywhere',
  BodyGap: 'gap-0.75',
  CompactBodyGap: 'gap-0.5',
  Icon: clsx(
    'grid size-(--hub-row-height-md) shrink-0 place-items-center rounded-(--hub-radius-inner)',
    'bg-hub-bg-emphasized text-hub-fg-secondary [&>svg]:size-4',
  ),
  Label: 'm-0 text-hub-md font-medium leading-[normal] text-hub-fg-title',
  Description: clsx('m-0 text-hub-sm font-[450] leading-[normal] text-hub-fg-muted', settingsInlineLink),
  Select: 'max-w-full',
  Control: 'flex min-w-0 max-w-full flex-none items-center',
  SwitchControl: 'pe-1.5',
  ValueBody: 'basis-40',
  ActionContent: clsx(
    'pointer-events-none relative z-(--hub-z-raised)',
    '[&_:where(a,button,input,select,textarea,label,summary,[contenteditable]:not([contenteditable=false]),[tabindex],[role=button],[role=link])]:pointer-events-auto',
  ),
  ValueControl: 'ms-auto justify-end',
  InputWidths: { compact: 'w-45', wide: 'w-64' },
  Input: 'leading-[normal]',
  Value: 'min-w-0 text-right leading-[normal] wrap-anywhere',
  ValueSize: 'text-hub-md',
  ValueMuted: 'font-[450] text-hub-fg-muted',
  ValueStrong: 'font-medium text-hub-fg-title',
  ReadOnlyValue: 'pe-0.5',
  DisabledText: 'opacity-50',
  Action: clsx(
    'inline-flex items-center gap-3 no-underline',
    'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
  ),
  ButtonAction: clsx(
    '-me-1.5 min-h-(--hub-row-height-md) rounded-full border-(length:--hub-hairline) border-solid border-transparent px-3 py-0',
    'enabled:cursor-pointer transition-colors duration-(--hub-duration-normal) motion-reduce:transition-none',
    focusRing,
  ),
  NeutralAction: 'bg-transparent enabled:hover:bg-hub-bg-hover',
  StrongAction: 'font-medium text-hub-fg-control',
  DangerAction: clsx('font-medium', buttonStyles.variants['danger-ghost']),
  LinkAction: 'min-h-7 outline-none [&:any-link]:cursor-pointer',
  // 整行按钮去掉胶囊外观，排版与链接一致。
  RowButton: 'm-0 min-h-7 border-0 bg-transparent p-0 font-sans outline-none enabled:cursor-pointer',
  LinkSize: 'text-hub-sm',
  ActionText: 'min-w-0',
  Chevron: 'size-4 shrink-0',
  Link: 'after:absolute after:inset-0 after:content-[""]',
} as const;
