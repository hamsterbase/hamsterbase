import { Emitter } from '@hamsterbase/foundation/event';
import {
  IContextKeyService,
  type IContextKey,
  type IContextKeyService as ContextKeyService,
} from '@hamsterbase/foundation/contextkey';
import {
  WebpageListFocus,
  WebpageListHasCurrent,
  WebpageListHasNext,
  WebpageListHasPrevious,
  type WebpageListNavigationService,
  type WebpageListNavigationState,
} from '@/library/services/webpage-list/common/webpageListNavigationService';

/** 方向键连续移动时只打开最后停留的网页。 */
const KEYBOARD_OPEN_DELAY = 180;

export class BrowserWebpageListNavigationService implements WebpageListNavigationService {
  readonly _serviceBrand = undefined;

  private readonly focusContext: IContextKey<boolean>;
  private readonly hasNextContext: IContextKey<boolean>;
  private readonly hasPreviousContext: IContextKey<boolean>;
  private readonly hasCurrentContext: IContextKey<boolean>;
  private readonly changeEmitter = new Emitter<void>();
  readonly onDidChange = this.changeEmitter.event;
  private readonly openListeners = new Set<(id: string) => void>();
  private ids: readonly string[] = [];
  private state: WebpageListNavigationState = { focused: false };
  private readonly revealListeners = new Set<(id: string) => void>();
  private openTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(@IContextKeyService private readonly contextKeyService: ContextKeyService) {
    this.focusContext = WebpageListFocus.bindTo(contextKeyService);
    this.hasNextContext = WebpageListHasNext.bindTo(contextKeyService);
    this.hasPreviousContext = WebpageListHasPrevious.bindTo(contextKeyService);
    this.hasCurrentContext = WebpageListHasCurrent.bindTo(contextKeyService);
  }

  getState(): WebpageListNavigationState {
    return this.state;
  }

  setItems(ids: readonly string[], selectedId: string | undefined): void {
    this.ids = ids;
    const current = this.state.cursorId;
    const cursorId =
      current && ids.includes(current)
        ? current
        : selectedId && ids.includes(selectedId)
          ? selectedId
          : ids[0];
    this.update({ cursorId });
  }

  setOpened(id: string | undefined): void {
    this.cancelScheduledOpen();
    this.update({ cursorId: id });
  }

  setFocused(focused: boolean): void {
    this.update({ focused });
  }

  open(id: string): void {
    this.cancelScheduledOpen();
    this.update({ cursorId: id });
    this.requestOpen(id);
  }

  selectNext(): void {
    this.moveCursor(1);
  }

  selectPrevious(): void {
    this.moveCursor(-1);
  }

  openCurrent(): void {
    const current = this.state.cursorId;
    if (current) this.open(current);
  }

  onDidRequestReveal(listener: (id: string) => void): () => void {
    this.revealListeners.add(listener);
    return () => this.revealListeners.delete(listener);
  }

  onDidRequestOpen(listener: (id: string) => void): () => void {
    this.openListeners.add(listener);
    return () => this.openListeners.delete(listener);
  }

  reset(): void {
    this.cancelScheduledOpen();
    this.ids = [];
    this.update({ cursorId: undefined, focused: false });
  }

  private moveCursor(offset: -1 | 1): void {
    if (this.ids.length === 0) return;
    const current = this.state.cursorId;
    const currentIndex = current ? this.ids.indexOf(current) : -1;
    const startingIndex = currentIndex < 0 ? (offset > 0 ? -1 : this.ids.length) : currentIndex;
    const nextIndex = Math.max(0, Math.min(this.ids.length - 1, startingIndex + offset));
    const next = this.ids[nextIndex];
    if (!next || next === current) return;
    this.update({ cursorId: next });
    for (const listener of this.revealListeners) listener(next);
    this.cancelScheduledOpen();
    this.openTimer = setTimeout(() => {
      this.openTimer = undefined;
      this.requestOpen(next);
    }, KEYBOARD_OPEN_DELAY);
  }

  private requestOpen(id: string): void {
    for (const listener of this.openListeners) listener(id);
  }

  private cancelScheduledOpen(): void {
    if (this.openTimer === undefined) return;
    clearTimeout(this.openTimer);
    this.openTimer = undefined;
  }

  private update(change: Partial<WebpageListNavigationState>): void {
    const { focused, cursorId } = this.state;
    Object.assign(this.state, change);
    this.updateContexts();
    if (focused !== this.state.focused || cursorId !== this.state.cursorId)
      this.changeEmitter.fire();
  }

  private updateContexts(): void {
    const index = this.state.cursorId ? this.ids.indexOf(this.state.cursorId) : -1;
    this.contextKeyService.bufferChangeEvents(() => {
      this.focusContext.set(this.state.focused);
      this.hasNextContext.set(index >= 0 && index < this.ids.length - 1);
      this.hasPreviousContext.set(index > 0);
      this.hasCurrentContext.set(index >= 0);
    });
  }
}
