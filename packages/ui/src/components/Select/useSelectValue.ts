import { useEffect, useState, type RefObject } from 'react';

interface Options {
  readonly value: string | undefined;
  readonly defaultValue: string | undefined;
  readonly onValueChange: ((value: string) => void) | undefined;
  readonly trigger: RefObject<HTMLButtonElement | null>;
  /** 触发器的 `form` 属性；变化时重新查找所属表单。 */
  readonly form: string | undefined;
}

/** 受控 / 非受控的选中值；非受控时随所属表单重置恢复 defaultValue。 */
export function useSelectValue({ value, defaultValue, onValueChange, trigger, form }: Options) {
  const [internal, setInternal] = useState(defaultValue ?? '');
  const controlled = value !== undefined;
  const current = value ?? internal;

  const commit = (next: string) => {
    if (!controlled) setInternal(next);
    if (next !== current) onValueChange?.(next);
  };

  // The hidden input cannot reset React state: restore the uncontrolled value when the owning form resets.
  // `reset` is cancelable and host listeners may run after this one (e.g. React's onReset at the root), so
  // decide once dispatch has finished; a microtask is not enough because user-initiated dispatch runs
  // microtasks between listeners.
  useEffect(() => {
    const owner = trigger.current?.form;
    if (!owner || controlled) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const reset = (event: Event) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (!event.defaultPrevented) setInternal(defaultValue ?? '');
      });
      timers.add(timer);
    };
    owner.addEventListener('reset', reset);
    return () => {
      owner.removeEventListener('reset', reset);
      timers.forEach(clearTimeout);
    };
  }, [controlled, defaultValue, form, trigger]);

  return { current, commit };
}
