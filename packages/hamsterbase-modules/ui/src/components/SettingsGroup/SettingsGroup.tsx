import { useId, useState, type ComponentPropsWithRef, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { ChevronRight } from 'lucide-react';
import { Input, type InputProps } from '../Input/Input';
import { Select, type SelectOption } from '../Select/Select';
import { Switch } from '../Switch/Switch';
import { Divider } from '../Divider/Divider';
import { settingsRoot } from '../SettingsSection/styles';
import { Stack } from '../Stack/Stack';
import { settingsGroupStyles as styles } from './styles';

interface SettingsItemBase {
  readonly id: string;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
}

type SettingsLabelTone = 'muted' | 'strong';

type SettingsLabelItem = { readonly type: 'label' } & (
  | { readonly href: string; readonly value?: ReactNode; readonly onClick?: never; readonly chevron?: boolean; readonly variant?: SettingsLabelTone }
  | { readonly href?: never; readonly value: ReactNode; readonly onClick: () => void; readonly chevron?: boolean; readonly variant?: SettingsLabelTone | 'danger' }
  | { readonly href?: never; readonly value: ReactNode; readonly onClick?: never; readonly chevron?: never; readonly variant?: SettingsLabelTone }
);

type SettingsInputItem = {
  readonly type: 'input';
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly inputWidth?: 'compact' | 'wide';
  readonly inputProps?: Omit<InputProps, 'id' | 'value' | 'defaultValue' | 'onChange' | 'disabled' | 'aria-labelledby' | 'aria-describedby'>;
};

export type SettingsItem = SettingsItemBase & (
  | { readonly type: 'switch'; readonly checked: boolean; readonly onChange: (checked: boolean) => void }
  | { readonly type: 'select'; readonly value: string; readonly options: readonly SelectOption[]; readonly onChange: (value: string) => void }
  | SettingsInputItem
  | SettingsLabelItem
  | { readonly type: 'custom'; readonly control: ReactNode; readonly disabled?: never }
);

export interface SettingsGroupProps extends Omit<ComponentPropsWithRef<'div'>, 'title' | 'children'> {
  readonly title?: ReactNode;
  readonly layout?: 'card' | 'separated';
  readonly items: readonly SettingsItem[];
}

/** 带箭头的按钮与链接一样整行响应点击；危险操作只响应按钮本身。 */
function isRowButton(item: SettingsItem) {
  return item.type === 'label' && item.onClick != null && item.chevron === true && item.variant !== 'danger';
}

function SettingsLabel({ item, labelId, descriptionId, onActionFocusVisibleChange }: {
  item: SettingsItemBase & SettingsLabelItem;
  labelId: string;
  descriptionId?: string;
  onActionFocusVisibleChange?: (focused: boolean) => void;
}) {
  const valueId = item.value != null ? `${labelId}-value` : undefined;
  const tone = item.variant === 'strong' ? styles.ValueStrong : styles.ValueMuted;
  if (item.href == null && item.onClick == null) {
    return <span className={clsx(styles.Value, styles.ValueSize, tone, item.variant !== 'strong' && styles.ReadOnlyValue,
      item.disabled && styles.DisabledText)}>{item.value}</span>;
  }

  const actionProps = {
    'aria-labelledby': valueId && item.value !== item.title ? `${labelId} ${valueId}` : labelId,
    'aria-describedby': descriptionId,
  };
  const content = <>
    {valueId && <span id={valueId} className={styles.ActionText}>{item.value}</span>}
    {(item.chevron ?? (item.href != null && !item.disabled)) && <ChevronRight aria-hidden="true" className={styles.Chevron} />}
  </>;

  if (item.href != null) {
    return <a {...actionProps} className={clsx(styles.Value, styles.Action, tone, styles.LinkAction,
      item.variant === 'strong' ? styles.ValueSize : styles.LinkSize, !item.disabled && styles.Link)}
      role={item.disabled ? 'link' : undefined}
      href={item.disabled ? undefined : item.href} tabIndex={item.disabled ? -1 : undefined}
      aria-disabled={item.disabled || undefined}
      onFocus={event => onActionFocusVisibleChange?.(event.currentTarget.matches(':focus-visible'))}
      onBlur={() => onActionFocusVisibleChange?.(false)}>{content}</a>;
  }
  if (isRowButton(item)) {
    return <button {...actionProps} className={clsx(styles.Value, styles.Action, tone, styles.RowButton,
      item.variant === 'strong' ? styles.ValueSize : styles.LinkSize, !item.disabled && styles.Link)}
      type="button" disabled={item.disabled} onClick={item.onClick}
      onFocus={event => onActionFocusVisibleChange?.(event.currentTarget.matches(':focus-visible'))}
      onBlur={() => onActionFocusVisibleChange?.(false)}>{content}</button>;
  }
  const buttonTone = item.variant === 'danger' ? styles.DangerAction
    : clsx(styles.NeutralAction, item.variant === 'strong' ? styles.StrongAction : styles.ValueMuted);
  return <button {...actionProps} className={clsx(styles.Value, styles.ValueSize, styles.Action, styles.ButtonAction, buttonTone)}
    type="button" disabled={item.disabled} onClick={item.onClick}>{content}</button>;
}

function SettingsControl({ item, controlId, labelId, descriptionId, onActionFocusVisibleChange }: {
  item: SettingsItem;
  controlId: string;
  labelId: string;
  descriptionId?: string;
  onActionFocusVisibleChange?: (focused: boolean) => void;
}) {
  const controlProps = {
    id: controlId,
    'aria-labelledby': labelId,
    'aria-describedby': descriptionId,
    disabled: item.disabled,
  };

  switch (item.type) {
    case 'switch':
      return <Switch {...controlProps} checked={item.checked} onChange={item.onChange} />;
    case 'select':
      return <Select {...controlProps} className={styles.Select} placement="bottom"
        value={item.value} options={item.options} onValueChange={item.onChange} />;
    case 'input':
      return <Input {...item.inputProps} {...controlProps} value={item.value}
        className={clsx(styles.Input, item.inputProps?.className)}
        onChange={event => item.onChange(event.currentTarget.value)} />;
    case 'label':
      return <SettingsLabel item={item} labelId={labelId} descriptionId={descriptionId}
        onActionFocusVisibleChange={onActionFocusVisibleChange} />;
    case 'custom':
      return item.control;
  }
}

function SettingsRow({ item, controlId, separated }: { item: SettingsItem; controlId: string; separated: boolean }) {
  const [actionFocusVisible, setActionFocusVisible] = useState(false);
  const labelId = `${controlId}-label`;
  const descriptionId = item.description != null ? `${controlId}-description` : undefined;
  const isLabel = item.type === 'label';
  const isDisplayRow = isLabel || item.type === 'custom';
  const isActionRow = isLabel && (item.href != null || isRowButton(item)) && !item.disabled;
  const isStaticValue = isLabel && item.href == null && item.onClick == null && !descriptionId && item.icon == null;
  const bodyGap = isLabel && item.variant === 'danger' ? styles.CompactBodyGap : styles.BodyGap;
  const controlWidth = item.type === 'input' ? styles.InputWidths[item.inputWidth ?? 'wide'] : undefined;
  return (
    <div className={clsx(styles.Row, isStaticValue ? styles.CompactRow : styles.StandardRow,
      separated && styles.Card, isActionRow && styles.ActionRow, isActionRow && actionFocusVisible && styles.ActionRowFocus)}>
      {!separated && <Divider edge="bottom" tone="subtle" inset={16} />}
      <div className={clsx(styles.RowContent, (isDisplayRow || item.type === 'input') && styles.ValueBody,
        isActionRow && styles.ActionContent, item.disabled && styles.DisabledText)}>
        {item.icon != null && <span className={styles.Icon} aria-hidden="true">{item.icon}</span>}
        <div className={clsx(styles.Body, bodyGap)}>
          {isDisplayRow
            ? <span id={labelId} className={styles.Label}>{item.title}</span>
            : <label id={labelId} htmlFor={controlId} className={styles.Label}>{item.title}</label>}
          {item.description != null && <div id={descriptionId} className={styles.Description}>{item.description}</div>}
        </div>
      </div>
      <div className={clsx(styles.Control, (isDisplayRow || item.type === 'input') && styles.ValueControl,
        item.type === 'switch' && styles.SwitchControl, controlWidth)}>
        <SettingsControl item={item} controlId={controlId} labelId={labelId} descriptionId={descriptionId}
          onActionFocusVisibleChange={isActionRow ? setActionFocusVisible : undefined} />
      </div>
    </div>
  );
}

export function SettingsGroup({
  title, layout = 'card', items, className, ...props
}: SettingsGroupProps) {
  const id = useId();
  const titleId = title != null ? `${id}-title` : undefined;
  const separated = layout === 'separated';
  const rows = items.map((item, index) => <SettingsRow key={item.id} item={item} controlId={`${id}-${index}`} separated={separated} />);
  return (
    <div {...props} role={props.role ?? 'group'}
      aria-labelledby={props['aria-labelledby'] ?? titleId}
      className={clsx(settingsRoot, className)}>
      {titleId != null && <h3 id={titleId} className={styles.Title}>{title}</h3>}
      {separated ? <Stack gap="settings-card">{rows}</Stack> : <div className={styles.Card}>{rows}</div>}
    </div>
  );
}
