import { localize } from '@/base/locales/nls';
import { MobileSheet } from '../MobileSheet/MobileSheet';

export interface MobileConfirmSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly description?: string;
  readonly confirmLabel: string;
  readonly danger?: boolean;
  readonly busy?: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

/** 移动端二次确认底部抽屉。 */
export function MobileConfirmSheet({
  open,
  title,
  description,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: MobileConfirmSheetProps) {
  return (
    <MobileSheet
      open={open}
      title={title}
      message={description}
      testId="mobile-confirm-sheet"
      onClose={busy ? () => undefined : onClose}
    >
      <div className="m-sheet-group">
        <button
          type="button"
          className={danger ? 'm-sheet-action is-danger' : 'm-sheet-action is-accent'}
          disabled={busy}
          data-testid="mobile-confirm-accept"
          onClick={onConfirm}
        >
          <span>{confirmLabel}</span>
        </button>
      </div>
      <div className="m-sheet-group">
        <button
          type="button"
          className="m-sheet-action is-cancel"
          disabled={busy}
          data-testid="mobile-confirm-cancel"
          onClick={onClose}
        >
          <span>{localize('common.cancel')}</span>
        </button>
      </div>
    </MobileSheet>
  );
}
