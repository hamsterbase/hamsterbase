import { localize } from '@/base/locales/nls';

export interface MobileSkeletonProps {
  readonly rows?: number;
}

/** 移动端加载骨架屏。 */
export function MobileSkeleton({ rows = 3 }: MobileSkeletonProps) {
  return (
    <div
      className="m-skeleton"
      role="status"
      aria-busy="true"
      aria-label={localize('common.loading')}
    >
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className={index % 3 === 1 ? 'm-skeleton-row is-short' : 'm-skeleton-row'}
        />
      ))}
    </div>
  );
}
