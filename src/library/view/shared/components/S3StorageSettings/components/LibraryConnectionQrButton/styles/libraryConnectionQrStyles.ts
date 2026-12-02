import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const libraryConnectionQrStyles = {
  Body: 'flex flex-col gap-4',
  // 二维码在深色主题下也保持白底黑码，保证手机相机稳定识别；外层占位尺寸固定，避免加载、失败与成功间跳动。
  Frame:
    'mx-auto flex aspect-square w-full max-w-[264px] items-center justify-center overflow-hidden rounded-[12px] border border-line bg-white',
  FrameMuted:
    'mx-auto flex aspect-square w-full max-w-[264px] flex-col items-center justify-center gap-3 rounded-[12px] border border-dashed border-line bg-surface-alt px-6 text-center',
  Canvas: 'block size-full select-none [image-rendering:pixelated]',
  StatusText: cx(font.UiSmall, 'm-0 text-muted'),
  ErrorIcon: 'text-danger',
  ErrorText: cx(font.UiSmall, 'm-0 text-body'),
  Steps: cx(font.Ui, 'm-0 flex list-none flex-col gap-2 p-0 text-body'),
  Step: 'flex items-start gap-2.5',
  StepIndex:
    'mt-px inline-flex size-[18px] shrink-0 items-center justify-center rounded-full bg-soft font-ui text-[11px] font-semibold leading-none text-muted',
  Warning: 'flex items-start gap-2.5 rounded-[10px] bg-danger/5 px-3.5 py-3',
  WarningIcon: 'mt-0.5 shrink-0 text-danger',
  WarningText: cx(font.UiSmall, 'm-0 text-body'),
  WarningTitle: 'block font-medium text-ink',
} as const;
