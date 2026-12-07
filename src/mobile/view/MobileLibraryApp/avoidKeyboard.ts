/**
 * iOS 键盘只缩小可视区域，不改变页面高度。按被遮住的高度增大弹层的底部留白并保持输入框可见，
 * 同时通过 --m-keyboard-inset 把底栏搜索框抬到键盘上方。
 */
export function avoidKeyboard(app: HTMLElement | null): (() => void) | undefined {
  const viewport = window.visualViewport;
  if (!app || !viewport) return;
  const update = () => {
    const focused = document.activeElement;
    // 聚焦底栏输入框时 iOS 会整体上推页面，复位后改为只抬高底栏，页面标题保持可见。
    if (viewport.offsetTop > 0 && focused?.matches('.m-tabbar-dock input')) {
      window.scrollTo(0, 0);
    }
    const covered = document.documentElement.clientHeight - viewport.offsetTop - viewport.height;
    if (viewport.scale > 1 || covered < 1) {
      app.style.removeProperty('--hbm-inset-bottom');
      app.style.removeProperty('--m-keyboard-inset');
      return;
    }
    app.style.setProperty(
      '--hbm-inset-bottom',
      `max(var(--m-safe-bottom), ${Math.round(covered)}px)`,
    );
    app.style.setProperty('--m-keyboard-inset', `${Math.round(covered)}px`);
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
