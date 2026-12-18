import type { ComponentPropsWithRef, ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { emptyStateStyles as styles } from './styles';

export type EmptyStateSize = keyof typeof styles.Sizes;

export interface EmptyStateProps
  extends Omit<ComponentPropsWithRef<'div'>, 'title' | 'children'> {
  readonly media?: ReactNode;
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly action?: ReactNode;
  readonly children?: ReactNode;
  readonly size?: EmptyStateSize;
}

export function EmptyState({
  media,
  title,
  description,
  action,
  children,
  size = 'md',
  className,
  ...props
}: EmptyStateProps) {
  const hasTitle = title != null && title !== false;
  const hasDescription = description != null && description !== false;
  return (
    <div {...props} className={clsx(styles.Root, styles.Sizes[size], className)}>
      {media != null && media !== false && (
        <div className={clsx(styles.Media, styles.MediaSizes[size])}>{media}</div>
      )}
      {(hasTitle || hasDescription) && (
        <div className={clsx(styles.Copy, styles.CopySizes[size])}>
          {hasTitle && <h2 className={styles.Title}>{title}</h2>}
          {hasDescription && (
            <div className={clsx(styles.Description, styles.DescriptionSizes[size])}>
              {description}
            </div>
          )}
        </div>
      )}
      {children}
      {action != null && action !== false && (
        <div className={clsx(styles.Action, styles.ActionSizes[size])}>{action}</div>
      )}
    </div>
  );
}
