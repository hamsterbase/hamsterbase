/** iOS 键盘只缩小可视区域，不改变页面高度。按被遮住的高度抬起弹层，并保持输入框可见。 */
export function avoidKeyboard(dialog: HTMLDialogElement): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const update = () => {
    const covered =
      viewport.scale > 1 ? 0 : dialog.clientHeight - viewport.offsetTop - viewport.height;
    dialog.style.setProperty('--m-keyboard', `${Math.max(0, Math.round(covered))}px`);
    const focused = document.activeElement;
    if (covered > 0 && focused?.matches('input, textarea') && dialog.contains(focused)) {
      focused.scrollIntoView({ block: 'nearest' });
    }
  };
  update();
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  return () => {
    viewport.removeEventListener('resize', update);
    viewport.removeEventListener('scroll', update);
  };
}
