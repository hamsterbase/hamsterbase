/** 打开弹窗。浏览器默认聚焦首个按钮，iOS 会因此画出焦点框；改为聚焦弹窗本身，输入框保留焦点。 */
export function openMobileDialog(dialog: HTMLDialogElement | null): void {
  if (!dialog || dialog.open) return;
  dialog.showModal();
  if (document.activeElement?.matches('input, textarea')) return;
  dialog.tabIndex = -1;
  dialog.focus();
}
