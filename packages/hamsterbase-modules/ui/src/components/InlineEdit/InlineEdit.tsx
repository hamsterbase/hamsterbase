import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ElementType,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { clsx } from 'clsx/lite';
import { inlineEditStyles as styles } from './styles';

type DataAttributes = {
  readonly [name: `data-${string}`]: string | number | boolean | null | undefined;
};

export interface InlineEditProps extends DataAttributes {
  readonly as?: ElementType;
  readonly className?: string;
  readonly textClassName?: string;
  readonly editorClassName?: string;
  readonly value: string;
  readonly placeholder?: string;
  readonly ariaLabel: string;
  readonly inputAriaLabel?: string;
  readonly inputProps?: DataAttributes;
  readonly display?: (currentValue: string) => ReactNode;
  readonly trailing?: ReactNode;
  readonly onMetaClick?: () => void;
  readonly restoreEmptyOnBlur?: boolean;
  readonly validate?: (draft: string) => { readonly value: string } | { readonly error: string };
  readonly onSave: (value: string) => Promise<void>;
  readonly saveErrorMessage?: string;
  readonly onSaveError?: (cause: unknown) => void | Promise<void>;
}

/**
 * 展示态与编辑态共享字体和行高，编辑框通过镜像内容自适应高度。
 * 支持失焦保存、按点击位置放置光标及卸载前提交合法草稿。
 */
export function InlineEdit({
  as: Tag = 'div',
  className,
  textClassName = styles.Text,
  editorClassName,
  value,
  placeholder,
  ariaLabel,
  inputAriaLabel = ariaLabel,
  inputProps,
  display,
  trailing,
  onMetaClick,
  restoreEmptyOnBlur = false,
  validate = (draft) => ({ value: draft }),
  onSave,
  saveErrorMessage,
  onSaveError,
  ...dataAttributes
}: InlineEditProps) {
  const [editing, setEditing] = useState(false);
  const [initialValue, setInitialValue] = useState(value);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [focusVisible, setFocusVisible] = useState(false);

  const errorId = useId();
  const valueRef = useRef<HTMLSpanElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const liveDraftRef = useRef(value);
  const caretOffsetRef = useRef<number | undefined>(undefined);
  const shouldFocusTextareaRef = useRef(false);
  const editSessionRef = useRef(0);
  const handledRef = useRef(false);
  const restoreFocusRef = useRef(false);

  const bindValue = useCallback((element: HTMLSpanElement | null) => {
    valueRef.current = element;
    if (element && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      element.focus();
    }
  }, []);

  // 编辑态尚未输入改动时跟随远端同步更新，避免覆盖已有输入。
  if (editing && draft === initialValue && value !== initialValue) {
    setInitialValue(value);
    setDraft(value);
  }

  const latestRef = useRef({
    editing,
    draft,
    initialValue,
    value,
    restoreEmptyOnBlur,
    validate,
    onSave,
    saveErrorMessage,
    onSaveError,
  });

  useLayoutEffect(() => {
    liveDraftRef.current = draft;
    latestRef.current = {
      editing,
      draft,
      initialValue,
      value,
      restoreEmptyOnBlur,
      validate,
      onSave,
      saveErrorMessage,
      onSaveError,
    };
  });

  const finishEdit = useCallback((restoreFocus: boolean) => {
    handledRef.current = true;
    shouldFocusTextareaRef.current = false;
    restoreFocusRef.current = restoreFocus;
    setEditing(false);
    setError(undefined);
  }, []);

  // 聚焦编辑框并在卸载时兜底提交合法草稿（例如编辑中途切换网页导致组件卸载）。
  const bindTextarea = useCallback((element: HTMLTextAreaElement | null) => {
    textareaRef.current = element;
    if (!element) return;
    const win = element.ownerDocument.defaultView;
    if (shouldFocusTextareaRef.current) {
      shouldFocusTextareaRef.current = false;
      element.focus();
      const pos = Math.min(caretOffsetRef.current ?? element.value.length, element.value.length);
      element.setSelectionRange(pos, pos);
    }
    const blurInput = () => element.blur();
    win?.addEventListener('blur', blurInput);
    return () => {
      textareaRef.current = null;
      win?.removeEventListener('blur', blurInput);
      const current = latestRef.current;
      if (!current.editing || handledRef.current) return;
      const latestDraft = liveDraftRef.current;
      if (latestDraft === current.initialValue) return;
      if (current.restoreEmptyOnBlur && !latestDraft.trim()) {
        finishEdit(false);
        return;
      }
      const checked = current.validate(latestDraft);
      if ('error' in checked) {
        setError(checked.error);
        return;
      }
      if (checked.value === current.value || checked.value === current.initialValue) {
        finishEdit(false);
        return;
      }
      const session = editSessionRef.current;
      handledRef.current = true;
      setSaving(true);
      let succeeded = false;
      void (async () => {
        try {
          await current.onSave(checked.value);
          succeeded = true;
          if (editSessionRef.current === session) finishEdit(false);
        } catch (cause) {
          if (editSessionRef.current === session) {
            setError(
              current.saveErrorMessage ?? (cause instanceof Error ? cause.message : String(cause)),
            );
          }
          await current.onSaveError?.(cause);
        } finally {
          if (editSessionRef.current === session) {
            if (!succeeded) handledRef.current = false;
            setSaving(false);
          }
        }
      })();
    };
  }, [finishEdit]);

  const startEdit = (caretOffset?: number) => {
    editSessionRef.current += 1;
    handledRef.current = false;
    shouldFocusTextareaRef.current = true;
    caretOffsetRef.current = caretOffset;
    liveDraftRef.current = value;
    setInitialValue(value);
    setDraft(value);
    setError(undefined);
    setFocusVisible(false);
    setEditing(true);
  };

  const commit = async (source: 'enter' | 'blur') => {
    if (handledRef.current) return;
    const latestDraft = liveDraftRef.current;
    if (latestDraft === initialValue || (source === 'blur' && restoreEmptyOnBlur && !latestDraft.trim())) {
      finishEdit(source === 'enter');
      return;
    }

    const checked = validate(latestDraft);
    if ('error' in checked) {
      setError(checked.error);
      return;
    }

    if (checked.value === value || checked.value === initialValue) {
      finishEdit(source === 'enter');
      return;
    }

    const activeRoot = getActiveRoot(textareaRef.current ?? valueRef.current);
    const focusedElement = activeRoot.activeElement;
    const session = editSessionRef.current;
    handledRef.current = true;
    setSaving(true);
    setError(undefined);
    let succeeded = false;
    try {
      await onSave(checked.value);
      succeeded = true;
      finishEdit(source === 'enter' && activeRoot.activeElement === focusedElement);
    } catch (cause) {
      setError(saveErrorMessage ?? (cause instanceof Error ? cause.message : String(cause)));
      await onSaveError?.(cause);
    } finally {
      if (editSessionRef.current === session) {
        if (!succeeded) handledRef.current = false;
        setSaving(false);
      }
    }
  };

  const handleDisplayClick = (event: MouseEvent<HTMLElement>) => {
    if ((event.metaKey || event.ctrlKey) && onMetaClick) {
      event.preventDefault();
      onMetaClick();
      return;
    }
    const node = valueRef.current;
    if (node && hasTextSelectionInside(node)) {
      return;
    }
    const offset = value && node ? resolveCaretOffset(node, event.clientX, event.clientY) : 0;
    startEdit(offset);
  };

  const handleDisplayKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (isComposingEvent(event)) return;
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'F2') {
      event.preventDefault();
      startEdit(value.length);
    }
  };

  if (editing) {
    return (
      <div className={clsx(styles.Root, className)}>
        <div
          className={clsx(
            styles.Editor,
            error ? styles.Invalid : styles.Transparent,
            editorClassName,
          )}
        >
          <span aria-hidden className={clsx(styles.Mirror, textClassName)}>
            {draft || placeholder || ' '}
            {'\u200b'}
          </span>
          <textarea
            {...dataAttributes}
            {...inputProps}
            ref={bindTextarea}
            rows={1}
            aria-label={inputAriaLabel}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? errorId : undefined}
            placeholder={placeholder}
            className={clsx(styles.Textarea, textClassName)}
            value={draft}
            readOnly={saving}
            onChange={(event) => {
              const next = event.target.value;
              liveDraftRef.current = next;
              setDraft(next);
              if (error) setError(undefined);
            }}
            onBlur={(event) => {
              if (textareaRef.current !== event.currentTarget) return;
              void commit('blur');
            }}
            onKeyDown={(event) => {
              if (isComposingEvent(event)) return;
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                if (!handledRef.current) finishEdit(true);
                return;
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                void commit('enter');
              }
            }}
          />
        </div>
        {error ? (
          <p id={errorId} className={styles.Error} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const isEmpty = !value && !placeholder;
  const needsLinePlaceholder = isEmpty || Boolean(value && !display && value.endsWith('\n'));

  return (
    <div className={clsx(styles.Root, className)}>
      <Tag
        className={clsx(styles.Row, textClassName)}
        data-focus-visible={focusVisible || undefined}
        onClick={handleDisplayClick}
      >
        <span
          {...dataAttributes}
          ref={bindValue}
          tabIndex={0}
          role="button"
          aria-label={ariaLabel}
          className={clsx(
            styles.Trigger,
            isEmpty && (trailing ? styles.TriggerEmptyInline : styles.TriggerEmpty),
            needsLinePlaceholder && styles.TriggerLinePlaceholder,
          )}
          onFocus={(event) => setFocusVisible(event.currentTarget.matches(':focus-visible'))}
          onBlur={() => setFocusVisible(false)}
          onKeyDown={handleDisplayKeyDown}
        >
          {value ? (
            display ? display(value) : value
          ) : placeholder ? (
            <span className={styles.Placeholder}>{placeholder}</span>
          ) : null}
        </span>
        {trailing ? (
          <>
            {'\u2060'}
            {trailing}
          </>
        ) : null}
      </Tag>
    </div>
  );
}

function getActiveRoot(node: Node | null): Document | ShadowRoot {
  if (!node) return document;
  const root = node.getRootNode();
  if ('activeElement' in root) return root as Document | ShadowRoot;
  return node.ownerDocument ?? document;
}

function isShadowRoot(node: Node): node is ShadowRoot {
  return node.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in node;
}

function getAncestorShadowRoots(node: Node): ShadowRoot[] {
  const shadowRoots: ShadowRoot[] = [];
  let root = node.getRootNode();
  while (isShadowRoot(root)) {
    shadowRoots.push(root);
    root = root.host.getRootNode();
  }
  return shadowRoots;
}

function hasTextSelectionInside(node: HTMLElement): boolean {
  const root = node.getRootNode();
  if (isShadowRoot(root)) {
    const shadowSelection = (
      root as ShadowRoot & { getSelection?: () => Selection | null }
    ).getSelection?.();
    if (
      shadowSelection &&
      !shadowSelection.isCollapsed &&
      ((shadowSelection.anchorNode && node.contains(shadowSelection.anchorNode)) ||
        (shadowSelection.focusNode && node.contains(shadowSelection.focusNode)))
    ) {
      return true;
    }
  }
  const selection = node.ownerDocument.defaultView?.getSelection() ?? null;
  if (!selection) return false;
  if (
    !selection.isCollapsed &&
    ((selection.anchorNode && node.contains(selection.anchorNode)) ||
      (selection.focusNode && node.contains(selection.focusNode)))
  ) {
    return true;
  }
  const getComposedRanges = (
    selection as Selection & {
      getComposedRanges?: (options?: { shadowRoots?: ShadowRoot[] }) => StaticRange[];
    }
  ).getComposedRanges;
  if (typeof getComposedRanges === 'function') {
    const shadowRoots = getAncestorShadowRoots(node);
    if (shadowRoots.length > 0) {
      const ranges = getComposedRanges.call(selection, { shadowRoots });
      for (const range of ranges) {
        if (
          !range.collapsed &&
          (node.contains(range.startContainer) || node.contains(range.endContainer))
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

function isComposingEvent(event: KeyboardEvent<HTMLElement>): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

/** 计算点击坐标在展示元素纯文本中的字符偏移，使编辑光标尽量落在点击处。 */
function resolveCaretOffset(root: HTMLElement, x: number, y: number): number | undefined {
  let targetNode: Node | null = null;
  let targetOffset = 0;

  const doc = root.ownerDocument as Document & {
    caretPositionFromPoint?: (
      px: number,
      py: number,
      options?: { shadowRoots?: ShadowRoot[] },
    ) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (px: number, py: number) => Range | null;
  };
  const shadowRoots = getAncestorShadowRoots(root);

  if (typeof doc.caretPositionFromPoint === 'function') {
    const position = doc.caretPositionFromPoint(
      x,
      y,
      shadowRoots.length > 0 ? { shadowRoots } : undefined,
    );
    if (position) {
      targetNode = position.offsetNode;
      targetOffset = position.offset;
    }
  } else if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(x, y);
    if (range) {
      targetNode = range.startContainer;
      targetOffset = range.startOffset;
    }
  }

  if (!targetNode || !root.contains(targetNode)) return undefined;

  if (targetNode.nodeType === Node.TEXT_NODE) {
    let total = 0;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const current = walker.currentNode;
      if (current === targetNode) return total + targetOffset;
      total += current.textContent?.length ?? 0;
    }
    return undefined;
  }

  const boundary = targetNode.childNodes[targetOffset] ?? null;
  let total = 0;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const current = walker.currentNode;
    if (boundary && (current === boundary || boundary.contains(current))) return total;
    total += current.textContent?.length ?? 0;
  }
  return total;
}
