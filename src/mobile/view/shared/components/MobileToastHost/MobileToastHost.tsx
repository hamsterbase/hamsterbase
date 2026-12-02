import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';

/** 移动端悬浮胶囊 Toast 宿主。 */
export function MobileToastHost() {
  const toastService = useService(IMobileToastService);
  useWatchEvent(toastService.onDidChange);
  const toast = toastService.current;
  if (!toast) return null;

  const Icon =
    toast.variant === 'error' ? AlertCircle : toast.variant === 'success' ? CheckCircle2 : Info;

  return (
    <div
      className="m-toast"
      data-variant={toast.variant}
      data-testid="mobile-toast"
      role={toast.variant === 'error' ? 'alert' : 'status'}
      aria-live={toast.variant === 'error' ? 'assertive' : 'polite'}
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
}
