import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const s3PairReceiveStyles = {
  Wrapper: 'mt-5 flex flex-col gap-2.5',
  TriggerRow:
    'flex w-full cursor-pointer items-center gap-3 rounded-(--hub-radius-lg) border-(length:--hub-hairline) border-line bg-soft px-3.5 py-3 text-left transition-colors hover:bg-selected disabled:cursor-not-allowed disabled:opacity-50',
  TriggerIcon:
    'inline-flex size-8 shrink-0 items-center justify-center rounded-(--hub-radius-md) bg-surface text-ink',
  TriggerBody: 'min-w-0 flex-1',
  TriggerTitle: cx(font.Ui, 'block font-medium text-ink'),
  TriggerSubtitle: cx(font.UiSmall, 'mt-0.5 block leading-[18px] text-muted'),
  TriggerChevron: 'shrink-0 text-muted',
  ImportedBanner:
    'm-0 flex items-start gap-2 rounded-(--hub-radius-md) border-(length:--hub-hairline) border-line bg-soft px-3 py-2.5 text-[12.5px] leading-[18px] text-ink',
  ImportedIcon: 'mt-0.5 shrink-0 text-success',
  DialogBody: 'flex flex-col gap-3 pt-1',
  InputForm: 'flex w-full flex-col gap-2',
  Box: 'flex min-h-[184px] flex-col items-center justify-center gap-3 px-2 py-4 text-center',
  Title: cx(font.Ui, 'm-0 font-medium text-ink'),
  Hint: cx(font.UiSmall, 'm-0 max-w-[300px] leading-[18px] text-muted'),
  CodeInput:
    'text-center font-mono text-[18px] tracking-[0.22em] tabular-nums placeholder:font-sans placeholder:text-[13px] placeholder:font-normal placeholder:tracking-normal',
  VerifyCode:
    'm-0 font-mono text-[36px] font-semibold tracking-[0.24em] text-ink tabular-nums select-all',
  ErrorText: cx(font.UiSmall, 'm-0 text-danger'),
  ErrorIcon: 'text-danger',
  Actions: 'flex items-center justify-center gap-2 pt-1',
  FooterActions: 'flex w-full items-center justify-end gap-2',
  StatusText: cx(font.UiSmall, 'm-0 text-muted'),
} as const;
