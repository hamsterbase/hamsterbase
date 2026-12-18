import { clsx } from 'clsx/lite';
import { inputStyles } from '../Input/styles';

export const textareaStyles = {
  Root: clsx(
    inputStyles.Base, inputStyles.Focus, 'block resize-y rounded-(--hub-radius-card) border-0 p-4',
    'shadow-hub-sm placeholder:text-hub-fg-placeholder [&[rows="3"]]:min-h-30',
    'aria-invalid:ring-1 aria-invalid:ring-hub-error-solid',
  ),
} as const;
