import { Divider, Segmented, type SegmentedItem } from '@hamsterbase-modules/ui';
import type { ReactNode } from 'react';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';

export function ReaderDetailsSidebar<T extends string>({
  id,
  label,
  open,
  items,
  value,
  onChange,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly open: boolean;
  readonly items: readonly SegmentedItem<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly children: ReactNode;
}) {
  return (
    <aside
      id={id}
      data-testid={id}
      aria-label={label}
      aria-hidden={!open}
      inert={!open}
      style={open ? undefined : { width: 0, borderLeftWidth: 0, visibility: 'hidden' }}
      className={annotationStyles.Sidebar}
    >
      <Divider edge="left" />
      <div className={annotationStyles.SidebarInner}>
        <div className={annotationStyles.SidebarTabs}>
          <Segmented<T> aria-label={label} value={value} onChange={onChange} items={items} />
        </div>
        <div className={annotationStyles.SidebarSurface}>{children}</div>
      </div>
    </aside>
  );
}
