// Sheet 下拉关闭也会派发 cancel。标出系统返回，便于多级面板只退一层。
export function handleMobileDialogBack(): boolean {
  const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
  const dialog =
    document.activeElement?.closest<HTMLDialogElement>('dialog[open]') ??
    dialogs[dialogs.length - 1];
  if (!dialog) return collapseReaderTools();
  if (dialog.dispatchEvent(new CustomEvent('cancel', { cancelable: true, detail: 'back' }))) {
    dialog.close();
  }
  return true;
}

// 工具栏展开状态由组件库内部管理，只能借它自带的 Escape 处理收起。
function collapseReaderTools(): boolean {
  const panel = document.querySelector('.m-reader-tools[data-expanded] [role="dialog"]');
  if (!panel) return false;
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}
