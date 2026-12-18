// Android 键盘缩小 WebView，且通常在弹窗关闭后才收起。只固定纸面，弹窗仍按可用高度布局。
export function createReadingArea() {
  let stage: HTMLDivElement | null = null;
  let observer: ResizeObserver | undefined;
  let frame = 0;
  let height = 0;
  let safeBottom = '';

  function release() {
    cancelAnimationFrame(frame);
    frame = 0;
    observer?.disconnect();
    observer = undefined;
    if (stage) {
      stage.style.height = '';
      stage.style.paddingBlock = '';
    }
  }

  return {
    bindViewport(element: HTMLDivElement | null) {
      stage = element;
      return () => {
        release();
        stage = null;
      };
    },
    bindEditor(element: HTMLDivElement | null) {
      if (!element || !stage) return;
      const reader = stage.parentElement!;
      cancelAnimationFrame(frame);
      frame = 0;
      if (!observer) {
        const style = getComputedStyle(stage);
        const width = reader.clientWidth;
        height = reader.clientHeight;
        safeBottom = style.getPropertyValue('--m-safe-bottom');
        stage.style.height = style.height;
        stage.style.paddingBlock = style.paddingTop + ' ' + style.paddingBottom;
        observer = new ResizeObserver(() => {
          if (reader.clientWidth !== width) release();
        });
        observer.observe(reader);
      }
      return () => {
        if (!observer) return;
        // WebView 高度与安全区可能不同帧恢复。分屏等真实尺寸变化则在键盘动画后重新排版。
        const deadline = performance.now() + 600;
        const restore = () => {
          if (
            performance.now() >= deadline ||
            (reader.clientHeight >= height &&
              getComputedStyle(reader).getPropertyValue('--m-safe-bottom') === safeBottom)
          ) {
            release();
          } else frame = requestAnimationFrame(restore);
        };
        restore();
      };
    },
  };
}
