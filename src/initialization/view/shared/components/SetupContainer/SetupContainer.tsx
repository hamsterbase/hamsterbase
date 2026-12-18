import { Divider } from '@hamsterbase-modules/ui';
import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cx } from '@/base/styles/cx';
import { setupStyles } from '@/initialization/view/shared/styles/setupStyles';

export interface SetupContainerProps extends HTMLAttributes<HTMLDivElement> {
  readonly footer?: ReactNode;
  readonly header?: ReactNode;
}

/** Setup 流程的固定尺寸卡片容器。 */
export const SetupContainer = forwardRef<HTMLDivElement, SetupContainerProps>(
  function SetupContainer({ children, className, footer, header, ...props }, ref) {
    return (
      <div {...props} className={cx(setupStyles.Container, className)} ref={ref}>
        {header != null ? <header className={setupStyles.Header}>{header}</header> : null}
        <div className={setupStyles.Content}>{children}</div>
        {footer != null ? (
          <footer className={setupStyles.Footer}>
            <Divider edge="top" />
            {footer}
          </footer>
        ) : null}
      </div>
    );
  },
);
