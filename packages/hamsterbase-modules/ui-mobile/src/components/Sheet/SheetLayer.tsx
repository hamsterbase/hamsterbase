import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react';
import { clsx } from 'clsx/lite';
import { animateSheetExit } from './animateSheetExit';
import { sheetLayerStyles as styles } from './styles';

export interface SheetLayerProps extends Omit<ComponentPropsWithoutRef<'dialog'>, 'open' | 'onClose'> {
  readonly placement?: 'bottom' | 'center';
  readonly dismissible?: boolean;
  readonly panelClassName?: string;
  readonly onClose: () => void;
}

/** 各类弹层共用的原生模态层，挂载即打开。遮罩、Escape、系统返回和下拉都只请求关闭，由宿主卸载。 */
export function SheetLayer({
  placement = 'bottom', dismissible = true, panelClassName, onClose, className, onCancel, onClick, children, ...props
}: SheetLayerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    // 快速重开或 StrictMode 重新挂载时，清掉同一容器中尚未结束的退场画面。
    dialog.parentElement?.querySelectorAll(':scope > [data-hbm-exit]').forEach(node => node.remove());
    dialog.showModal();
    return () => {
      if (dialog.open) animateSheetExit(dialog);
      dialog.close();
    };
  }, []);

  return (
    // 浏览器不允许连续拦截取消，不可关闭时直接声明不响应 Escape 和系统返回。
    <dialog {...props} ref={ref} data-hbm-placement={placement} closedby={dismissible ? undefined : 'none'}
      className={clsx(styles.Layer, styles.Placement[placement], className)}
      onCancel={event => {
        onCancel?.(event);
        // 文件选择框和嵌套弹层的取消事件也会冒泡到这里，只响应自身的取消。
        if (event.defaultPrevented || event.target !== event.currentTarget) return;
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={event => {
        onClick?.(event);
        if (!event.defaultPrevented && dismissible && event.target === event.currentTarget) onClose();
      }}
    >
      <div className={clsx(styles.Panel, styles.PanelPlacement[placement], panelClassName)}>{children}</div>
    </dialog>
  );
}

/** showModal 按 autofocus 属性选择初始焦点，而 React 的 autoFocus 不写入该属性。 */
export function focusOnOpen(element: HTMLElement | null) {
  element?.setAttribute('autofocus', '');
}
