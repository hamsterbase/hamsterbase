/** 下层通过命令显示提示，由 toast overlay 实现处理函数。 */
export const SHOW_TOAST_COMMAND_ID = 'desktop.toast.show';

export interface ShowToastOptions {
  readonly message: string;
  readonly description?: string;
  readonly variant?: 'success' | 'error';
  readonly duration?: number;
  readonly action?: { readonly label: string; readonly onClick: () => void | Promise<void> };
  readonly onClose?: () => void;
}
