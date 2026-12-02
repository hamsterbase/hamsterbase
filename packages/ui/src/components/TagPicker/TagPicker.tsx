import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { clsx } from 'clsx/lite';
import { Plus, Tag } from 'lucide-react';
import { Checkbox } from '../Checkbox/Checkbox';
import { Divider } from '../Divider/Divider';
import { Popover, type PopoverAlign, type PopoverSide } from '../Popover/Popover';
import { tagPickerStyles as styles } from './styles';

export interface TagPickerProps
  extends Omit<ComponentPropsWithRef<'div'>, 'children' | 'defaultValue' | 'onChange'> {
  /** 已选标签列表（受控）。 */
  readonly value?: readonly string[];
  /** 非受控模式的初始已选标签。 */
  readonly defaultValue?: readonly string[];
  /** 候选标签列表；浮层打开期间顺序保持稳定，避免连续切换时选项跳动。 */
  readonly options: readonly string[];
  /** 已选标签变化回调；返回 Promise 时自动进入忙碌态并在失败时展示错误。 */
  readonly onChange?: (next: string[]) => void | Promise<void>;
  /** 新增或创建标签时的回调；返回 Promise 时自动进入忙碌态并在失败时展示错误。 */
  readonly onAdd?: (tag: string) => void | Promise<void>;
  /** 移除标签时的回调；返回 Promise 时自动进入忙碌态并在失败时展示错误。 */
  readonly onRemove?: (tag: string) => void | Promise<void>;
  /** 是否允许根据搜索词创建新标签。 */
  readonly creatable?: boolean;
  /** 浮层首选弹出方向。 */
  readonly side?: PopoverSide;
  /** 浮层交叉轴对齐方式。 */
  readonly align?: PopoverAlign;
  /** 浮层与锚点的间距（px）。 */
  readonly offset?: number;
  /** 受控展开状态。 */
  readonly open?: boolean;
  /** 非受控初始展开状态。 */
  readonly defaultOpen?: boolean;
  /** 展开状态变化通知。 */
  readonly onOpenChange?: (open: boolean) => void;
  /** 禁用交互并关闭浮层。 */
  readonly disabled?: boolean;
  /** 是否启用全屏透明遮罩，拦截外部点击与悬停，避免关闭浮层时误触底层元素。 */
  readonly backdrop?: boolean;
  /** 外部传入的错误文案；未传时展示异步回调抛出的错误。 */
  readonly error?: string;
  /** 自定义异步错误的文案格式化。 */
  readonly formatError?: (cause: unknown) => string;
  /** 无已选标签时的按钮文案，同时作为添加按钮与浮层的默认无障碍名称。 */
  readonly addLabel?: string;
  /** 已选标签胶囊的无障碍名称模板。 */
  readonly editTagLabel?: (tag: string) => string;
  /** 搜索框占位文案。 */
  readonly searchPlaceholder?: string;
  /** 搜索框无障碍名称。 */
  readonly searchLabel?: string;
  /** 选项列表无障碍名称。 */
  readonly listLabel?: string;
  /** 创建新标签项的前缀文案。 */
  readonly createLabel?: string;
  /** 无可选项且搜索为空时的提示文案。 */
  readonly emptyText?: string;
  /** 浮层面板的附加类名。 */
  readonly popoverClassName?: string;
}

type TriggerKind = { readonly kind: 'tag'; readonly tag: string } | { readonly kind: 'add' };
type OpenFrom = TriggerKind & {
  readonly trigger: HTMLElement;
  readonly pointer: boolean;
};

function defaultFormatError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function uniqueStrings(items: readonly string[]): string[] {
  return [...new Set(items)];
}

export function TagPicker({
  value: controlledValue,
  defaultValue = [],
  options: rawOptions,
  onChange,
  onAdd,
  onRemove,
  creatable = true,
  side = 'left',
  align = 'start',
  offset = 8,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  disabled = false,
  backdrop = true,
  error: controlledError,
  formatError = defaultFormatError,
  addLabel = '添加标签',
  editTagLabel = (tag) => `编辑标签 ${tag}`,
  searchPlaceholder = '搜索或新建标签…',
  searchLabel = '标签名称',
  listLabel = '标签列表',
  createLabel = '创建',
  emptyText = '输入以创建标签',
  popoverClassName,
  className,
  ref: hostRef,
  ...props
}: TagPickerProps) {
  const popupId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [internalValue, setInternalValue] = useState<readonly string[]>(defaultValue);
  const selected = controlledValue ?? internalValue;

  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = (controlledOpen ?? internalOpen) && !disabled;

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [internalError, setInternalError] = useState<string>();
  const [openFrom, setOpenFrom] = useState<OpenFrom>();
  // 方向键移动选项后，空格切换勾选；继续编辑或输入法组合时恢复普通空格输入。
  const [navigating, setNavigating] = useState(false);
  // 浮层打开期间固定选项顺序，取消勾选的标签也保留在原位，便于连续切换。
  const [sessionOrder, setSessionOrder] = useState<readonly string[]>(() =>
    defaultOpen ? uniqueStrings([...rawOptions, ...selected]) : [],
  );

  const openFromRef = useRef<OpenFrom | undefined>(undefined);
  const openRef = useRef(open);
  openRef.current = open;
  const openingIdRef = useRef(0);

  const attachRoot = useCallback(
    (node: HTMLDivElement | null) => {
      rootRef.current = node;
      const cleanup = typeof hostRef === 'function' ? hostRef(node) : undefined;
      if (hostRef && typeof hostRef !== 'function') hostRef.current = node;
      return () => {
        rootRef.current = null;
        if (typeof cleanup === 'function') cleanup();
        else if (typeof hostRef === 'function') hostRef(null);
        else if (hostRef) hostRef.current = null;
      };
    },
    [hostRef],
  );

  const setOpenState = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setInternalOpen(next);
      if (next !== (controlledOpen ?? internalOpen)) onOpenChange?.(next);
    },
    [controlledOpen, internalOpen, onOpenChange],
  );

  // 打开期间保留初始顺序，外部新同步或刚创建的标签追加在末尾。
  const ordered = open
    ? uniqueStrings([...sessionOrder, ...rawOptions, ...selected])
    : uniqueStrings([...rawOptions, ...selected]);
  const knownTags = new Set(ordered);
  const search = query.trim();
  const normalizedSearch = search.toLocaleLowerCase();
  const entries = ordered
    .filter((tag) => tag.toLocaleLowerCase().includes(normalizedSearch))
    .map((tag) => ({ tag, create: false }));
  if (creatable && search && !knownTags.has(search)) {
    entries.push({ tag: search, create: true });
  }
  const active = Math.min(activeIndex, Math.max(0, entries.length - 1));
  const displayError = controlledError ?? internalError;

  // 受控打开或打开期间新增候选时同步固定顺序。
  useEffect(() => {
    if (!open) return;
    setSessionOrder((previous) => {
      const next = uniqueStrings([...previous, ...rawOptions, ...selected]);
      return next.length === previous.length ? previous : next;
    });
  }, [open, rawOptions, selected]);

  // 禁用时同步收敛非受控展开状态。
  useEffect(() => {
    if (disabled && internalOpen) setInternalOpen(false);
  }, [disabled, internalOpen]);

  // 标签列表使用 display: contents，以第一枚标签为锚点；无标签或从加号入口打开时锚定到添加按钮。
  const resolveAnchor = useCallback((): HTMLElement | null => {
    const from = openFromRef.current;
    if (from?.kind === 'add') return addButtonRef.current;
    return listRef.current?.querySelector<HTMLElement>('button') ?? addButtonRef.current;
  }, []);

  const restoreTriggerFocus = useCallback((from: OpenFrom | undefined) => {
    const sameTag =
      from?.kind === 'tag'
        ? listRef.current?.querySelector<HTMLElement>(`button[data-tag="${CSS.escape(from.tag)}"]`)
        : null;
    const target = from?.trigger.isConnected ? from.trigger : (sameTag ?? addButtonRef.current);
    target?.focus({ preventScroll: true });
  }, []);

  const close = useCallback(
    (restoreFocus = true) => {
      const from = openFromRef.current;
      openFromRef.current = undefined;
      setOpenFrom(undefined);
      setOpenState(false);
      if (restoreFocus) {
        restoreTriggerFocus(from);
      } else if (document.activeElement instanceof HTMLElement && rootRef.current?.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    },
    [restoreTriggerFocus, setOpenState],
  );

  const handlePopoverOpenChange = useCallback(
    (next: boolean) => {
      if (!next) {
        openFromRef.current = undefined;
        setOpenFrom(undefined);
      }
      setOpenState(next);
    },
    [setOpenState],
  );

  const shouldIgnoreOutsideClick = useCallback((target: EventTarget | null) => {
    return target instanceof Node && Boolean(rootRef.current?.contains(target));
  }, []);

  const activate = useCallback(
    (index: number) => {
      setActiveIndex(index);
      document.getElementById(`${popupId}-${index}`)?.scrollIntoView({ block: 'nearest' });
    },
    [popupId],
  );

  const openFromTrigger = (event: MouseEvent<HTMLButtonElement>, target: TriggerKind) => {
    if (disabled) return;
    const trigger = event.currentTarget;
    if (open && openFromRef.current?.trigger === trigger) {
      close(event.detail === 0);
      return;
    }
    const from: OpenFrom = { ...target, trigger, pointer: event.detail > 0 };
    openFromRef.current = from;
    setOpenFrom(from);
    if (!open) {
      openingIdRef.current += 1;
      setQuery('');
      setInternalError(undefined);
      setActiveIndex(0);
      setNavigating(false);
      setSessionOrder(uniqueStrings([...rawOptions, ...selected]));
      setOpenState(true);
    } else {
      inputRef.current?.focus({ preventScroll: true });
    }
  };

  /** 点击后清空搜索，空格保留当前项，回车确认并关闭浮层。 */
  const selectTag = (tag: string, after: 'reset' | 'keep' | 'close') => {
    if (busy || disabled) return;
    const opening = openingIdRef.current;
    const isCurrentOpening = () => openingIdRef.current === opening && openRef.current;
    const exists = selected.includes(tag);
    const next = exists ? selected.filter((item) => item !== tag) : [...selected, tag];

    const finalize = () => {
      if (controlledValue === undefined) setInternalValue(next);
      if (!isCurrentOpening()) return;
      setSessionOrder((order) => (order.includes(tag) ? order : [...order, tag]));
      if (after === 'close') {
        close(!openFromRef.current?.pointer);
        return;
      }
      if (after === 'reset') {
        setQuery('');
        activate(0);
      }
      inputRef.current?.focus({ preventScroll: true });
    };

    setInternalError(undefined);
    try {
      const first = exists ? onRemove?.(tag) : onAdd?.(tag);
      const result =
        first && typeof (first as PromiseLike<void>).then === 'function'
          ? (first as Promise<void>).then(() => onChange?.(next))
          : onChange?.(next);

      if (result && typeof (result as PromiseLike<void>).then === 'function') {
        setBusy(true);
        void (result as Promise<void>)
          .then(finalize)
          .catch((cause) => {
            if (isCurrentOpening()) setInternalError(formatError(cause));
          })
          .finally(() => setBusy(false));
        return;
      }
      finalize();
    } catch (cause) {
      if (isCurrentOpening()) setInternalError(formatError(cause));
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    const entry = entries[active];
    if (entry && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setNavigating(true);
      activate(
        Math.max(0, Math.min(entries.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))),
      );
      return;
    }
    if (event.key === 'Enter' && entry) {
      event.preventDefault();
      selectTag(entry.tag, 'close');
      return;
    }
    if (event.key === ' ' && navigating && entry) {
      event.preventDefault();
      if (!event.repeat) selectTag(entry.tag, 'keep');
    }
  };

  return (
    <div {...props} ref={attachRoot} className={clsx(styles.Root, className)}>
      {selected.length > 0 ? (
        <ul ref={listRef} className={styles.PillList}>
          {selected.map((tag) => (
            <li key={tag} className={styles.PillItem}>
              <button
                type="button"
                className={styles.Pill}
                data-tag={tag}
                disabled={disabled}
                aria-label={editTagLabel(tag)}
                aria-expanded={open}
                aria-haspopup="dialog"
                aria-controls={open ? popupId : undefined}
                onClick={(event) => openFromTrigger(event, { kind: 'tag', tag })}
              >
                <span className={styles.PillLabel}>{tag}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <button
        ref={addButtonRef}
        type="button"
        className={selected.length ? styles.AddIcon : styles.AddEmpty}
        disabled={disabled}
        aria-label={addLabel}
        title={selected.length ? addLabel : undefined}
        data-active={(open && openFrom?.kind === 'add') || undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? popupId : undefined}
        onClick={(event) => openFromTrigger(event, { kind: 'add' })}
      >
        {selected.length ? (
          <Plus aria-hidden="true" size={14} />
        ) : (
          <>
            <Tag aria-hidden="true" size={16} />
            <span>{addLabel}</span>
          </>
        )}
      </button>
      <Popover
        id={popupId}
        open={open}
        onOpenChange={handlePopoverOpenChange}
        anchor={resolveAnchor}
        side={side}
        align={align}
        offset={offset}
        padding="none"
        backdrop={backdrop}
        initialFocusRef={inputRef}
        restoreFocus={false}
        shouldIgnoreOutsideClick={shouldIgnoreOutsideClick}
        aria-label={addLabel}
        className={clsx(styles.Popover, popoverClassName)}
        onKeyDown={handleKeyDown}
      >
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${popupId}-options`}
          aria-activedescendant={entries.length ? `${popupId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-label={searchLabel}
          className={styles.Search}
          placeholder={searchPlaceholder}
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          value={query}
          onChange={(event) => {
            setNavigating(false);
            setQuery(event.target.value);
            activate(0);
          }}
          onCompositionStart={() => setNavigating(false)}
        />
        <Divider />
        <div
          id={`${popupId}-options`}
          role="listbox"
          aria-label={listLabel}
          aria-multiselectable="true"
          className={styles.List}
        >
          {entries.map(({ tag, create }, index) => {
            const isSelected = selected.includes(tag);
            return (
              <div
                key={create ? `__create__:${tag}` : tag}
                id={`${popupId}-${index}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={busy || undefined}
                tabIndex={-1}
                data-active={active === index || undefined}
                data-create={create || undefined}
                className={styles.Option}
                onPointerMove={(event) => {
                  if (event.movementX || event.movementY) activate(index);
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (!busy) selectTag(tag, 'reset');
                }}
              >
                {create ? (
                  <Plus aria-hidden="true" size={16} />
                ) : (
                  <Checkbox
                    aria-hidden="true"
                    tabIndex={-1}
                    checked={isSelected}
                    readOnly
                    className={styles.OptionCheckbox}
                  />
                )}
                {create ? (
                  <span className={styles.CreateText}>
                    <span>{createLabel}</span>
                    <span className={styles.CreateName}>{`"${tag}"`}</span>
                  </span>
                ) : (
                  <span className={styles.OptionLabel}>{tag}</span>
                )}
              </div>
            );
          })}
          {!entries.length ? <p className={styles.Empty}>{emptyText}</p> : null}
        </div>
        {displayError ? (
          <p className={styles.Error} role="alert">
            {displayError}
          </p>
        ) : null}
      </Popover>
    </div>
  );
}
