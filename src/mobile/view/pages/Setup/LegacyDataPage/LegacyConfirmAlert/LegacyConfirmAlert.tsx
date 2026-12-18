import { useCallback } from 'react';
import { createPortal } from 'react-dom';
import { openMobileDialog } from '@/mobile/view/shared/utils/openMobileDialog';
import './legacyConfirmAlert.css';

export interface LegacyConfirmAlertProps {
  readonly open: boolean;
  readonly title: string;
  readonly description: string;
  readonly secondaryLabel: string;
  readonly primaryLabel: string;
  readonly danger?: boolean;
  readonly busy?: boolean;
  readonly testId?: string;
  readonly secondaryTestId?: string;
  readonly primaryTestId?: string;
  readonly onSecondary: () => void;
  readonly onPrimary: () => void;
}

/** 居中圆角确认弹窗：左对齐标题与描述，底部左右并排双胶囊按钮。 */
export function LegacyConfirmAlert({
  open,
  title,
  description,
  secondaryLabel,
  primaryLabel,
  danger = false,
  busy = false,
  testId,
  secondaryTestId,
  primaryTestId,
  onSecondary,
  onPrimary,
}: LegacyConfirmAlertProps) {
  const bindDialog = useCallback((dialog: HTMLDialogElement | null) => {
    if (!dialog) return;
    openMobileDialog(dialog);
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  if (!open) return null;

  return createPortal(
    <dialog
      ref={bindDialog}
      className="m-legacy-alert-backdrop"
      aria-label={title}
      data-testid={testId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onSecondary();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onSecondary();
      }}
    >
      <div className="m-legacy-alert-card">
        <h2 className="m-legacy-alert-title">{title}</h2>
        <p className="m-legacy-alert-message">{description}</p>
        <div className="m-legacy-alert-actions">
          <button
            type="button"
            className="m-button m-legacy-alert-btn"
            disabled={busy}
            data-testid={secondaryTestId}
            onClick={onSecondary}
          >
            {secondaryLabel}
          </button>
          <button
            type="button"
            className={
              danger
                ? 'm-button is-danger m-legacy-alert-btn'
                : 'm-button is-primary m-legacy-alert-btn'
            }
            disabled={busy}
            data-testid={primaryTestId}
            onClick={onPrimary}
          >
            {primaryLabel}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
