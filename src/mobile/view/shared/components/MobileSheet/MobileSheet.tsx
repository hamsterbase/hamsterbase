import { X } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { localize } from '@/base/locales/nls';
import { openMobileDialog } from '@/mobile/view/shared/utils/openMobileDialog';
import { avoidKeyboard } from './avoidKeyboard';
import { MobileSheetHandle } from './MobileSheetHandle/MobileSheetHandle';

export interface MobileSheetProps {
  readonly open: boolean;
  readonly title?: string;
  readonly message?: string;
  readonly label?: string;
  readonly testId?: string;
  readonly placement?: 'bottom' | 'center';
  /** 提供提交操作的表单在标题左侧显示关闭按钮，右侧显示提交按钮。 */
  readonly action?: ReactNode;
  /** 忙碌时禁用各个关闭入口。 */
  readonly closeDisabled?: boolean;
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
  closeDisabled = false,
  action,
  onClose,
  children,
}: MobileSheetProps) {
  const bindDialog = useCallback((dialog: HTMLDialogElement | null) => {
    if (!dialog) return;
    openMobileDialog(dialog);
    const stopAvoiding = avoidKeyboard(dialog);
    return () => {
      stopAvoiding();
      if (dialog.open) dialog.close();
    };
  }, []);

  if (!open) return null;

  return createPortal(
    <dialog
      ref={bindDialog}
      className={placement === 'center' ? 'm-sheet-backdrop is-centered' : 'm-sheet-backdrop'}
      aria-label={label ?? title ?? localize('mobile.moreActions')}
      data-testid={testId}
      onCancel={(event) => {
        event.preventDefault();
        if (!closeDisabled) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !closeDisabled) onClose();
      }}
    >
      <div className="m-sheet">
        {placement === 'bottom' && !title && <MobileSheetHandle disabled={closeDisabled} />}
        {title || message || action ? (
          <div className="m-sheet-body">
            {title || action ? (
              <div className={action ? 'm-sheet-heading is-form' : 'm-sheet-heading'}>
                {action ? (
                  <button
                    type="button"
                    className="m-glass m-top-action m-sheet-close"
                    disabled={closeDisabled}
                    aria-label={localize('common.close')}
                    onClick={onClose}
                  >
                    <X aria-hidden size={18} strokeWidth={1.75} />
                  </button>
                ) : null}
                {title &&
                  (placement === 'bottom' ? (
                    <MobileSheetHandle title={title} disabled={closeDisabled} />
                  ) : (
                    <h2 className="m-sheet-title">{title}</h2>
                  ))}
                {action ? <div className="m-sheet-heading-action">{action}</div> : null}
              </div>
            ) : null}
            {message ? <p className="m-sheet-message">{message}</p> : null}
          </div>
        ) : null}
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
