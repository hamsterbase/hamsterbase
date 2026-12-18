/** 宿主可直接卸载整个弹层。退场只保留静态画面，不延迟业务回调或占用模态焦点。 */
export function animateSheetExit(dialog: HTMLDialogElement) {
  const panel = dialog.firstElementChild;
  if (!(panel instanceof HTMLElement) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const style = getComputedStyle(panel);
  if (!parseFloat(style.animationDuration)) return;

  const exit = dialog.cloneNode(true) as HTMLDialogElement;
  exit.open = false;
  exit.inert = true;
  exit.setAttribute('aria-hidden', 'true');
  exit.dataset.hbmExit = '';
  exit.removeAttribute('id');
  exit.removeAttribute('data-testid');
  for (const node of exit.querySelectorAll('[id], [data-testid], [autofocus], [name]')) {
    node.removeAttribute('id');
    node.removeAttribute('data-testid');
    node.removeAttribute('autofocus');
    node.removeAttribute('name');
  }
  exit.querySelectorAll('dialog, iframe').forEach(node => node.remove());

  const copy = exit.firstElementChild as HTMLElement;
  // 中途关闭或拖动松手时，从当前可见位置继续。
  if (dialog.dataset.hbmPlacement === 'bottom') {
    const offset = panel.getBoundingClientRect().bottom - dialog.getBoundingClientRect().bottom;
    copy.style.translate = 'none';
    copy.style.transform = `translateY(${offset}px)`;
  } else {
    copy.style.opacity = style.opacity;
  }
  exit.style.backgroundColor = getComputedStyle(dialog).backgroundColor;
  // 毛玻璃、变换等会让 fixed 相对祖先定位。退场也要留在浏览器顶层。
  if (typeof exit.showPopover === 'function') {
    exit.popover = 'manual';
    dialog.after(exit);
    exit.showPopover();
  } else {
    dialog.ownerDocument.body.append(exit);
  }
  copy.scrollTop = panel.scrollTop;
  const remove = () => exit.remove();
  const animation = exit.getAnimations()[0];
  if (animation) void animation.finished.then(remove, remove);
  else remove();
}
