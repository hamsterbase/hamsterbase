import { useEffect, useRef, useState, type ComponentPropsWithRef, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { Check, CircleAlert, Info, X } from 'lucide-react';
import { IconButton } from '../IconButton/IconButton';
import { toastStyles as styles } from './styles';
import { cssMs } from '../../utils/css';

export type ToastVariant = 'info' | 'success' | 'error';

export interface ToastAction {
  readonly label: ReactNode;
  readonly onClick: () => void | Promise<void>;
}

export interface ToastProps extends Omit<ComponentPropsWithRef<'div'>, 'children'> {
  readonly message: ReactNode;
  readonly description?: ReactNode;
  readonly variant?: ToastVariant;
  readonly action?: ToastAction;
  readonly duration?: number;
  readonly revision?: number;
  readonly closeLabel: string;
  readonly onDismiss: () => void;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Toast({
  message,
  description,
  variant = 'info',
  action,
  duration = variant === 'error' ? 8000 : 4000,
  revision = 0,
  closeLabel,
  onDismiss,
  className,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  ...props
}: ToastProps) {
  const card = useRef<HTMLDivElement>(null);
  const previousRevision = useRef(revision);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const paused = hovered || focused;

  // revision 变化：取消正在进行的退出，并强调当前卡片。
  useEffect(() => {
    if (previousRevision.current === revision) return;
    previousRevision.current = revision;
    setClosing(false);
    const element = card.current;
    if (!element || reducedMotion()) return;
    const animation = element.animate(
      [
        { transform: 'scale(1)', easing: 'ease-out', offset: 0 },
        { transform: 'scale(1.05)', easing: 'linear', offset: 0.125 },
        { transform: 'scale(1.05)', easing: 'ease-in-out', offset: 0.25 },
        { transform: 'scale(1)', offset: 1 },
      ],
      { duration: cssMs(element, '--hub-duration-emphasis') },
    );
    return () => animation.cancel();
  }, [revision]);

  useEffect(() => {
    if (!duration || paused || busy) return;
    const timer = setTimeout(() => setClosing(true), duration);
    return () => clearTimeout(timer);
  }, [duration, revision, paused, busy]);

  useEffect(() => {
    if (!closing) return;
    // 等退出动画播完再通知调用方；没有动画（如减少动效）时立即完成。
    let cancelled = false;
    const animations = card.current?.parentElement?.getAnimations() ?? [];
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      if (!cancelled) dismiss.current();
    });
    return () => {
      cancelled = true;
    };
  }, [closing]);

  const runAction = async () => {
    if (busy || !action) return;
    setBusy(true);
    // 失败时不关闭也不吞掉异常；如何提示由调用方在 onClick 内决定。
    try {
      await action.onClick();
      setClosing(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      {...props}
      className={clsx(styles.Root, className)}
      data-closing={closing || undefined}
      onMouseEnter={(event) => {
        setHovered(true);
        onMouseEnter?.(event);
      }}
      onMouseLeave={(event) => {
        setHovered(false);
        onMouseLeave?.(event);
      }}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
        onBlur?.(event);
      }}
    >
      <div
        ref={card}
        className={styles.Card}
        data-variant={variant}
        data-expanded={Boolean(description || action) || undefined}
      >
        <span className={styles.icons[variant]}>
          {variant === 'success' ? (
            <Check size={11} strokeWidth={3} aria-hidden />
          ) : variant === 'error' ? (
            <CircleAlert size={16} aria-hidden />
          ) : (
            <Info size={16} aria-hidden />
          )}
        </span>
        <div className={styles.Content}>
          <div
            role={variant === 'error' ? 'alert' : 'status'}
            aria-atomic="true"
            className={styles.Message}
          >
            {message}
          </div>
          {description && <div className={styles.Description}>{description}</div>}
          {action && (
            <button
              type="button"
              className={styles.Action}
              disabled={busy}
              onClick={() => void runAction()}
            >
              {action.label}
            </button>
          )}
        </div>
        <IconButton
          variant="ghost"
          size="sm"
          className={styles.Close}
          aria-label={closeLabel}
          disabled={busy}
          onClick={() => setClosing(true)}
        >
          <X aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}
