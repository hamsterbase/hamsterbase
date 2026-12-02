import type { Event } from '@hamsterbase/foundation/event';
import { useEffectEvent, useLayoutEffect, useReducer } from 'react';

/** 订阅事件后读取当前值，按需过滤引发渲染的变化。 */
export function useWatchEvent<T>(
  event: Event<T> | undefined,
  shouldRender?: (change: T) => boolean,
): void {
  const [, render] = useReducer((version: number) => version + 1, 0);
  const onChange = useEffectEvent((change: T) => {
    if (!shouldRender || shouldRender(change)) render();
  });
  useLayoutEffect(() => {
    if (!event) return;
    const subscription = event(onChange);
    // 首次渲染到建立订阅之间，状态可能已经发生变化。
    render();
    return () => subscription.dispose();
  }, [event]);
}
