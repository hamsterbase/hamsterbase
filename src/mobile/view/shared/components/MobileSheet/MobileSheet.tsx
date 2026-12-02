import { X } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { localize } from '@/base/locales/nls';

export interface MobileSheetProps {
  readonly open: boolean;
  readonly title?: string;
  readonly message?: string;
  readonly label?: string;
  readonly testId?: string;
  readonly placement?: 'bottom' | 'center';
  /** 在居中弹窗的右上角显示图标关闭按钮。 */
  readonly closeButton?: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/** 使用原生 dialog 的移动端弹层，支持点击遮罩和 Escape 关闭。 */
export function MobileSheet({
  open,
  title,
  message,
  label,
  testId,
  placement = 'bottom',
  closeButton = false,
  onClose,
  children,
}: MobileSheetProps) {
  const bindDialog = useCallback((dialog: HTMLDialogElement | null) => {
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  if (!open) return null;

  const showCloseButton = closeButton && placement === 'center';

  return createPortal(
    <dialog
      ref={bindDialog}
      className={placement === 'center' ? 'm-sheet-backdrop is-centered' : 'm-sheet-backdrop'}
      aria-label={label ?? title ?? localize('mobile.moreActions')}
      data-testid={testId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={showCloseButton ? 'm-sheet has-close' : 'm-sheet'}>
        {placement === 'bottom' && <div className="m-sheet-grabber" aria-hidden />}
        {title || message ? (
          <div className="m-sheet-body">
            {title ? <h2 className="m-sheet-title">{title}</h2> : null}
            {message ? <p className="m-sheet-message">{message}</p> : null}
          </div>
        ) : null}
        {showCloseButton ? (
          <button
            type="button"
            className="m-sheet-close"
            aria-label={localize('common.close')}
            onClick={onClose}
          >
            <X aria-hidden size={18} strokeWidth={2} />
          </button>
        ) : null}
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
