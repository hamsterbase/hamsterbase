import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { settingsRoot, settingsSectionStyles as styles } from './styles';

export interface SettingsSectionProps extends Omit<ComponentPropsWithRef<'section'>, 'title' | 'children'> {
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}

export function SettingsSection({ title, subtitle, action, children, className, ...props }: SettingsSectionProps) {
  const id = useId();
  const titleId = title != null ? `${id}-title` : undefined;
  const subtitleId = subtitle != null ? `${id}-subtitle` : undefined;
  const hasText = titleId != null || subtitleId != null;
  return (
    <section {...props}
      aria-labelledby={props['aria-labelledby'] ?? titleId}
      aria-describedby={props['aria-describedby'] ?? subtitleId}
      className={clsx(settingsRoot, className)}>
      {(hasText || action != null) && (
        <div className={styles.Header}>
          {hasText && (
            <div className={styles.HeaderText}>
              {titleId != null && <h2 id={titleId} className={styles.Title}>{title}</h2>}
              {subtitleId != null && <div id={subtitleId} className={styles.Subtitle}>{subtitle}</div>}
            </div>
          )}
          {action != null && <div className={styles.Action}>{action}</div>}
        </div>
      )}
      <div className={styles.Body}>{children}</div>
    </section>
  );
}
