import { DragDropManager, Draggable, PointerSensor } from '@dnd-kit/dom';
import './mobileSheetHandle.css';

function bindDragHandle(handle: HTMLElement | null) {
  const panel = handle?.closest<HTMLElement>('.m-sheet');
  const dialog = panel?.closest('dialog');
  if (!handle || !panel || !dialog) return;

  const manager = new DragDropManager({
    plugins: [],
    sensors: [PointerSensor.configure({ activationConstraints: [] })],
  });
  const draggable = new Draggable({ id: 'sheet', element: panel, handle }, manager);
  let settling: Animation | undefined;

  const unbindMove = manager.monitor.addEventListener('dragmove', ({ operation, to }) => {
    if (to) panel.style.translate = `0 ${Math.max(0, to.y - operation.position.initial.y)}px`;
  });
  const unbindEnd = manager.monitor.addEventListener(
    'dragend',
    ({ operation, nativeEvent, canceled }) => {
      const { initial, current } = operation.position;
      // 松手可能先于下一帧的 dragmove，使用最终触点判断是否越过关闭距离。
      const y = nativeEvent instanceof PointerEvent ? nativeEvent.clientY : current.y;
      const distance = Math.max(0, y - initial.y);
      const close = !canceled && distance >= Math.min(96, panel.offsetHeight * 0.35);
      const from = panel.style.translate || '0 0px';
      panel.style.removeProperty('translate');
      if (!close && !distance && from === '0 0px') return;

      draggable.disabled = true;
      settling = panel.animate([{ translate: from }, { translate: close ? '0 100%' : '0 0px' }], {
        duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      });
      settling.addEventListener(
        'finish',
        () => {
          settling?.cancel();
          draggable.disabled = false;
          // 与 Escape 共用 dialog 的取消入口，由当前弹窗判断是否允许关闭。
          if (close) dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
        },
        { once: true },
      );
    },
  );
  return () => {
    unbindMove();
    unbindEnd();
    settling?.cancel();
    panel.style.removeProperty('translate');
    draggable.destroy();
    manager.destroy();
  };
}

/** 有标题时从标题下拉，操作按钮和内容区保留各自的触控交互。 */
export function MobileSheetHandle({ title, disabled }: { title?: string; disabled: boolean }) {
  const ref = disabled ? undefined : bindDragHandle;
  if (title) {
    return (
      <h2
        ref={ref}
        className="m-sheet-title m-sheet-drag-title"
        data-disabled={disabled || undefined}
      >
        {title}
      </h2>
    );
  }
  return (
    <div
      ref={ref}
      className="m-sheet-handle"
      aria-hidden="true"
      data-disabled={disabled || undefined}
    />
  );
}
