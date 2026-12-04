/** iOS 键盘只缩小可视区域，不改变页面高度。按被遮住的高度增大弹层的底部留白，并保持输入框可见。 */
export function avoidKeyboard(app: HTMLElement | null): (() => void) | undefined {
  const viewport = window.visualViewport;
  if (!app || !viewport) return;
  const update = () => {
    const covered = document.documentElement.clientHeight - viewport.offsetTop - viewport.height;
    if (viewport.scale > 1 || covered < 1) {
      app.style.removeProperty('--hbm-inset-bottom');
      return;
    }
    app.style.setProperty(
      '--hbm-inset-bottom',
      `max(var(--m-safe-bottom), ${Math.round(covered)}px)`,
    );
    const focused = document.activeElement;
    if (focused?.matches('dialog :is(input, textarea)'))
      focused.scrollIntoView({ block: 'nearest' });
  };
  update();
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  return () => {
    viewport.removeEventListener('resize', update);
    viewport.removeEventListener('scroll', update);
  };
}
