import { ConfirmDialog } from '@hamsterbase-modules/ui-mobile';
import { localize } from '@/base/locales/nls';

export interface MobileConfirmSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly description?: string;
  readonly confirmLabel: string;
  readonly danger?: boolean;
  readonly busy?: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

/** 为移动端确认弹窗提供产品文案和测试定位。 */
export function MobileConfirmSheet({ busy, onClose, ...props }: MobileConfirmSheetProps) {
  return (
    <ConfirmDialog
      {...props}
      loading={busy}
      cancelLabel={localize('common.cancel')}
      data-testid="mobile-confirm-sheet"
      confirmButtonProps={{ 'data-testid': 'mobile-confirm-accept' }}
      cancelButtonProps={{ 'data-testid': 'mobile-confirm-cancel' }}
      onCancel={onClose}
    />
  );
}
