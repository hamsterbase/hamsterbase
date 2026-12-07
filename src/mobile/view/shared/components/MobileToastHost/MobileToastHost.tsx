import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';

/** 移动端悬浮胶囊 Toast 宿主；打开模态 Sheet 时自动挂载进顶层 dialog 以保持可见与可点击。 */
export function MobileToastHost() {
  const toastService = useService(IMobileToastService);
  useWatchEvent(toastService.onDidChange);
  const toast = toastService.current;
  if (!toast) return null;

  const Icon =
    toast.variant === 'error' ? AlertCircle : toast.variant === 'success' ? CheckCircle2 : Info;

  const node = (
    <div
      className="m-toast"
      data-variant={toast.variant}
      data-testid="mobile-toast"
      role={toast.variant === 'error' ? 'alert' : 'status'}
      aria-live={toast.variant === 'error' ? 'assertive' : 'polite'}
      onClick={(event) => event.stopPropagation()}
    >
      <Icon aria-hidden size={16} strokeWidth={2} className="m-toast-icon" />
      <span>{toast.message}</span>
      {toast.action ? (
        <button
          type="button"
          className="m-toast-action"
          disabled={toast.busy}
          data-testid="mobile-toast-action"
          onClick={() => void toastService.runAction(toast.id)}
        >
          {toast.action.label}
        </button>
      ) : null}
    </div>
  );

  return toastService.modalHost ? createPortal(node, toastService.modalHost) : node;
}
