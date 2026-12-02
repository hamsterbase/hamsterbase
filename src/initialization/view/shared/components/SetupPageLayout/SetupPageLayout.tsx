import { forwardRef, type HTMLAttributes } from 'react';
import { cx } from '@/base/styles/cx';
import { setupStyles } from '@/initialization/view/shared/styles/setupStyles';

export interface SetupPageLayoutProps extends HTMLAttributes<HTMLElement> {}

/** Setup 页面顶边锚定、水平居中的页面级布局。 */
export const SetupPageLayout = forwardRef<HTMLElement, SetupPageLayoutProps>(
  function SetupPageLayout({ className, ...props }, ref) {
    return <main {...props} className={cx(setupStyles.PageLayout, className)} ref={ref} />;
  },
);
