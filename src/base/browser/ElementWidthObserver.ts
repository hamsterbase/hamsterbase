import { Emitter } from '@hamsterbase/foundation/event';

/** 通过 ref 回调观察元素宽度；元素解绑时停止观察。 */
export class ElementWidthObserver {
  private measuredWidth: number | undefined;
  get width(): number | undefined {
    return this.measuredWidth;
  }
  private readonly widthEmitter = new Emitter<void>();
  readonly onDidChangeWidth = this.widthEmitter.event;

  readonly attach = (element: HTMLElement | null): (() => void) | undefined => {
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || this.measuredWidth === entry.contentRect.width) return;
      this.measuredWidth = entry.contentRect.width;
      this.widthEmitter.fire();
    });
    observer.observe(element);
    return () => observer.disconnect();
  };
}
