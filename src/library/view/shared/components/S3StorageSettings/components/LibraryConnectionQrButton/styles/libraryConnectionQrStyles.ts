import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const libraryConnectionQrStyles = {
  Body: 'flex flex-col gap-4 pt-1',
  // 二维码在深色主题下也保持白底黑码，保证手机相机稳定识别；外层占位尺寸固定，避免加载、失败与成功间跳动。
  Frame:
    'mx-auto flex aspect-square w-full max-w-[228px] items-center justify-center overflow-hidden rounded-(--hub-radius-lg) border-(length:--hub-hairline) border-line bg-white',
  FrameMuted:
    'mx-auto flex aspect-square w-full max-w-[228px] flex-col items-center justify-center gap-3 rounded-(--hub-radius-lg) border border-dashed border-input-line bg-soft px-6 text-center',
  Canvas: 'block size-full select-none [image-rendering:pixelated]',
  StatusText: cx(font.UiSmall, 'm-0 text-muted'),
  ErrorIcon: 'text-danger',
  SuccessIcon: 'text-success',
  ErrorText: cx(font.UiSmall, 'm-0 text-body'),
  Steps: cx(font.UiSmall, 'm-0 flex list-none flex-col gap-2 p-0 leading-[18px] text-body'),
  Step: 'flex items-start gap-2.5',
  StepIndex:
    'mt-px inline-flex size-[17px] shrink-0 items-center justify-center rounded-full bg-soft font-ui text-[10.5px] font-medium leading-none tabular-nums text-muted',
  Warning: 'flex items-start gap-2 border-t-(length:--hub-hairline) border-line pt-3.5',
  WarningIcon: 'mt-0.5 shrink-0 text-muted',
  WarningText: cx(font.UiSmall, 'm-0 leading-[18px] text-muted'),
  WarningTitle: 'block font-medium text-ink',
  PairBox: 'flex min-h-[328px] flex-col items-center justify-center gap-3 px-2 py-4 text-center',
  PairLabel: cx(font.UiSmall, 'm-0 text-muted'),
  PairCode:
    'm-0 font-mono text-[32px] font-semibold tracking-[0.18em] text-ink tabular-nums select-all',
  PairTitle: cx(font.Ui, 'm-0 font-medium text-ink'),
  PairHint: cx(font.UiSmall, 'm-0 max-w-[300px] leading-[18px] text-muted'),
  PairForm: 'flex w-full max-w-[240px] flex-col items-stretch gap-2.5 pt-1',
  PairInput:
    'text-center font-mono text-[18px] tracking-[0.22em] tabular-nums placeholder:font-sans placeholder:text-[13px] placeholder:font-normal placeholder:tracking-normal',
  PairError: cx(font.UiSmall, 'm-0 text-danger'),
  PairActions: 'flex items-center justify-center gap-2 pt-1',
} as const;
