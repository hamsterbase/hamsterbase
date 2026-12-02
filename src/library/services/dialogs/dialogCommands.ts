export const OPEN_CONFIRM_DIALOG_COMMAND_ID = 'desktop.confirm.open';
export interface ConfirmDialogOptions {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly danger?: boolean;
  readonly onConfirm: () => Promise<void>;
}
export const OPEN_SMART_VIEW_COMMAND_ID = 'desktop.smartView.open';
export const DELETE_SMART_VIEW_COMMAND_ID = 'desktop.smartView.delete';
/** 打开或关闭网页搜索；默认快捷键 ⌘K / Ctrl+K。 */
export const TOGGLE_SEARCH_COMMAND_ID = 'desktop.search.toggle';
