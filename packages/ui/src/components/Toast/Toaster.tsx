import { useSyncExternalStore, type ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { Toast } from './Toast';
import type { ToastStore } from './ToastStore';
import { toastStyles as styles } from './styles';

export interface ToasterProps extends Omit<ComponentPropsWithRef<'div'>, 'children'> {
  readonly store: ToastStore;
  readonly closeLabel: string;
}

export function Toaster({ store, closeLabel, className, ...props }: ToasterProps) {
  const items = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  if (items.length === 0) return null;
  return (
    <div role="region" {...props} className={clsx(styles.Viewport, className)}>
      {items.map(({ id, options: { onClose: _onClose, ...options }, revision }) => (
        <Toast
          key={id}
          {...options}
          revision={revision}
          closeLabel={closeLabel}
          onDismiss={() => store.dismiss(id)}
        />
      ))}
    </div>
  );
}
