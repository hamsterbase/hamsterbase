import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cx } from '@/base/styles/cx';
import { titleDescriptionStyles } from '@/initialization/view/shared/components/TitleDescription/styles/titleDescriptionStyles';

export interface TitleDescriptionProps extends Omit<
  HTMLAttributes<HTMLElement>,
  'children' | 'title'
> {
  readonly description: ReactNode;
  readonly title: ReactNode;
}

/** Setup 页面中由主标题与说明文本组成的标题区域。 */
export const TitleDescription = forwardRef<HTMLElement, TitleDescriptionProps>(
  function TitleDescription({ className, description, title, ...props }, ref) {
    return (
      <header {...props} className={cx(titleDescriptionStyles.Root, className)} ref={ref}>
        <h1 className={titleDescriptionStyles.Title}>{title}</h1>
        <p className={titleDescriptionStyles.Description}>{description}</p>
      </header>
    );
  },
);
