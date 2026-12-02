import type { ReactNode } from 'react';

export interface MobileEmptyStateProps {
  readonly title: string;
  readonly description?: string;
  readonly icon?: ReactNode;
  readonly inline?: boolean;
  readonly action?: ReactNode;
}

/** 移动端居中空态：默认极简纯文案，对齐桌面端 Linear 紧凑空态。 */
export function MobileEmptyState({
  title,
  description,
  icon,
  inline = false,
  action,
}: MobileEmptyStateProps) {
  return (
    <div className={inline ? 'm-empty is-inline' : 'm-empty'} data-testid="mobile-empty">
      {icon ? (
        <span className="m-empty-icon" aria-hidden>
          {icon}
        </span>
      ) : null}
      <p className={description || action ? 'm-empty-title' : 'm-empty-message'}>{title}</p>
      {description ? <p className="m-empty-desc">{description}</p> : null}
      {action ? <div className="m-empty-action">{action}</div> : null}
    </div>
  );
}
