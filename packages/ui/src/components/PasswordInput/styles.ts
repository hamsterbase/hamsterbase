import { clsx } from 'clsx/lite';
import { focusRing } from '../../utils/focus';
import { inputStyles } from '../Input/styles';

export const passwordInputStyles = {
  Root: clsx(
    inputStyles.Base, inputStyles.Frame, inputStyles.Focus, 'flex items-center',
    'has-disabled:opacity-50 not-has-disabled:not-focus-within:not-aria-invalid:hover:border-hub-border-control-hover',
  ),
  Input: 'h-full min-w-0 flex-1 border-0 bg-transparent px-3 font-sans text-hub-md font-normal text-inherit outline-none placeholder:text-hub-fg-placeholder disabled:cursor-not-allowed',
  Toggle: clsx(
    'inline-grid h-full shrink-0 place-items-center rounded-(--hub-radius-md) border-0 bg-transparent px-3',
    'text-hub-fg-secondary focus-visible:-outline-offset-1 disabled:cursor-not-allowed', focusRing,
  ),
} as const;
