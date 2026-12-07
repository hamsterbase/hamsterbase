import type { LucideIcon } from 'lucide-react';

export interface MobileTabIconProps {
  readonly icon: LucideIcon;
  readonly active: boolean;
  /** 在图标右上角显示同步失败的红点。 */
  readonly showSyncError?: boolean;
}

/** 底部导航的分区图标，当前分区使用较粗的描边。 */
export function MobileTabIcon({ icon: Icon, active, showSyncError = false }: MobileTabIconProps) {
  return (
    <>
      <Icon aria-hidden size={18} strokeWidth={active ? 2 : 1.65} />
      {showSyncError ? <span className="m-tab-status-dot is-danger" aria-hidden /> : null}
    </>
  );
}
