import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { input, inputBase } from '@/base/styles/input';

export const fieldStyles = {
  Label: cx(font.Eyebrow, 'text-muted'),
  Input: cx(inputBase, input.lg, 'font-ui'),
  // 与普通输入框保持同高、同边框、同阴影和同水平内边距，消除两列底部错位。
  SecretRow: cx(
    font.Ui,
    'flex h-8 items-center rounded-control border border-input-line bg-input text-ink shadow-[var(--hb-panel-shadow)] transition-colors duration-100 hover:border-accent focus-within:border-accent focus-within:outline-none [&_button]:px-2.5 [&_input]:px-2.5',
  ),
  CheckboxRow:
    'flex cursor-pointer items-start gap-3 rounded-[10px] border-[0.5px] border-line bg-surface px-4 py-3 shadow-[var(--hb-panel-shadow)] transition-colors duration-100 hover:bg-surface-alt',
  Checkbox: 'mt-0.5',
  CheckboxBody: 'min-w-0',
  CheckboxLabel: cx(font.Ui, 'block font-medium text-ink'),
  CheckboxDescription: cx(font.UiSmall, 'mt-0.5 block text-muted'),
} as const;
