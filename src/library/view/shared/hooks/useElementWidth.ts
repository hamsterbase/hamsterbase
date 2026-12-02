import { ElementWidthObserver } from '@/base/browser/ElementWidthObserver';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { useState } from 'react';

/** 返回元素宽度与用于 ref 的绑定函数；尚未测量时宽度为 undefined。 */
export function useElementWidth(): readonly [number | undefined, ElementWidthObserver['attach']] {
  const [observer] = useState(() => new ElementWidthObserver());
  useWatchEvent(observer.onDidChangeWidth);
  return [observer.width, observer.attach] as const;
}
