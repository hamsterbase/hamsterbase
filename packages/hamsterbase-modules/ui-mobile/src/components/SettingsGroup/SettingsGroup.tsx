import { useId, useState, type ComponentPropsWithoutRef, type ComponentPropsWithRef, type ReactElement, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { ChevronRight, ChevronsUpDown, LoaderCircle } from 'lucide-react';
import { SelectDialog, type SelectOption } from '../Select/SelectDialog';
import { Switch } from '../Switch/Switch';
import type { DataAttributes } from '../../utils/dataAttributes';
import { settingsGroupStyles as styles } from './styles';

type ItemAttributes<Tag extends 'a' | 'button'> =
  Omit<ComponentPropsWithoutRef<Tag>, 'id' | 'title' | 'type' | 'value' | 'children' | 'onChange'> & DataAttributes;

export interface SettingsLinkProps extends ComponentPropsWithoutRef<'a'>, DataAttributes {
  readonly href: string;
}

interface SettingsItemBase {
  readonly id: string;
  readonly title: ReactNode;
  readonly description?: ReactNode;
}

interface SettingsSelect {
  readonly type: 'select';
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly onChange: (value: string) => void;
}

export type SettingsItem = SettingsItemBase & (
  | { readonly type: 'label'; readonly value?: ReactNode }
  | { readonly type: 'switch'; readonly checked: boolean; readonly onChange: (checked: boolean) => void } & ItemAttributes<'button'>
  | SettingsSelect & ItemAttributes<'button'>
  | { readonly type: 'button'; readonly value?: ReactNode; readonly icon?: ReactNode; readonly danger?: boolean; readonly loading?: boolean } & ItemAttributes<'button'>
  | { readonly type: 'link'; readonly href: string; readonly value?: ReactNode; readonly icon?: ReactNode } & ItemAttributes<'a'>
);

export interface SettingsGroupProps extends Omit<ComponentPropsWithRef<'div'>, 'title' | 'children'> {
  readonly title?: ReactNode;
  readonly items: readonly SettingsItem[];
  readonly renderLink?: (props: SettingsLinkProps) => ReactElement;
}

type RowProps = { readonly item: SettingsItem; readonly renderLink?: SettingsGroupProps['renderLink'] };

function SettingsRow({ item, renderLink }: RowProps) {
  const labelId = useId();
  const descriptionId = item.description != null ? `${labelId}-description` : undefined;
  const [selecting, setSelecting] = useState(false);
  const { id: _id, title, description, ...control } = item;
  const text = (
    <span className={styles.Text}>
      <span id={labelId} className={styles.Title}>{title}</span>
      {descriptionId && <span id={descriptionId} className={styles.Description}>{description}</span>}
    </span>
  );

  switch (control.type) {
    case 'label':
      return <div className={styles.Row}>{text}{control.value != null && <span className={styles.Value}>{control.value}</span>}</div>;
    case 'switch': {
      const { type: _type, ...button } = control;
      return <div className={styles.Row}>{text}<Switch aria-labelledby={labelId} aria-describedby={descriptionId} {...button} /></div>;
    }
    case 'select': {
      const { type: _type, value, options, onChange, className, onClick, ...button } = control;
      return (
        <>
          <button {...button} type="button" aria-haspopup="dialog" className={clsx(styles.Row, styles.Interactive, styles.Default, className)}
            onClick={event => {
              onClick?.(event);
              if (!event.defaultPrevented) setSelecting(true);
            }}
          >
            {text}
            <span className={styles.Trailing}>
              <span className={styles.ShortValue}>{options.find(option => option.value === value)?.label}</span>
              <ChevronsUpDown size={14} strokeWidth={1.8} className={styles.Icon} aria-hidden="true" />
            </span>
          </button>
          {selecting && (
            <SelectDialog aria-labelledby={labelId} options={options} value={value} onChange={onChange}
              onClose={() => setSelecting(false)} />
          )}
        </>
      );
    }
    case 'button': {
      // 按系统设置页惯例：就地操作用主色文字、危险操作用红字，右侧不放箭头；进行中才显示转圈。
      const { type: _type, value, icon, danger, loading = false, className, ...button } = control;
      return (
        <button {...button} type="button" aria-busy={loading || undefined}
          className={clsx(styles.Row, styles.Interactive, danger ? styles.Danger : styles.Action, className)}>
          {text}
          {(value != null || icon != null || loading) && (
            <span className={styles.Trailing}>
              {value != null && <span className={styles.ShortValue}>{value}</span>}
              {loading
                ? <LoaderCircle size={16} strokeWidth={1.8} className={styles.Spinner} aria-hidden="true" />
                : icon != null && <span className={danger ? styles.DangerIcon : styles.Icon} aria-hidden="true">{icon}</span>}
            </span>
          )}
        </button>
      );
    }
    case 'link': {
      const { type: _type, value, icon = <ChevronRight size={16} strokeWidth={1.75} />, className, ...link } = control;
      const props: SettingsLinkProps = {
        ...link,
        className: clsx(styles.Row, styles.Interactive, styles.Default, className),
        children: (
          <>
            {text}
            <span className={styles.Trailing}>
              {value != null && <span className={styles.ShortValue}>{value}</span>}
              <span className={styles.Icon} aria-hidden="true">{icon}</span>
            </span>
          </>
        ),
      };
      return renderLink ? renderLink(props) : <a {...props} />;
    }
  }
}

/** 圆角分组内的设置行。按钮、链接和单选整行可点，开关只响应自身。 */
export function SettingsGroup({ title, items, renderLink, ...props }: SettingsGroupProps) {
  const id = useId();
  const titleId = title != null ? id : undefined;
  return (
    <div {...props} role={props.role ?? 'group'} aria-labelledby={props['aria-labelledby'] ?? titleId}>
      {titleId && <h2 id={titleId} className={styles.GroupTitle}>{title}</h2>}
      <div className={styles.Group}>
        {items.map(item => <SettingsRow key={item.id} item={item} renderLink={renderLink} />)}
      </div>
    </div>
  );
}
