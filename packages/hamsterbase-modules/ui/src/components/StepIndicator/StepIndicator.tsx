import type { ComponentPropsWithRef, ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { Divider } from '../Divider/Divider';
import { stepIndicatorStyles as styles } from './styles';

export interface StepIndicatorItem {
  readonly id: string;
  readonly label: ReactNode;
}

export interface StepIndicatorProps extends Omit<ComponentPropsWithRef<'ol'>, 'children'> {
  readonly steps: readonly StepIndicatorItem[];
  readonly activeId: string;
  readonly 'aria-label': string;
}

/** 仅展示当前步骤，导航与业务进度由调用方管理。 */
export function StepIndicator({ steps, activeId, className, ...props }: StepIndicatorProps) {
  return (
    <ol {...props} className={clsx(styles.Root, className)}>
      {steps.map((step, index) => (
        <li key={step.id} className={styles.Item} aria-current={activeId === step.id ? 'step' : undefined}>
          {index > 0 && <Divider length={20} />}
          <span className={activeId === step.id ? styles.Active : styles.Rest}>{step.label}</span>
        </li>
      ))}
    </ol>
  );
}
