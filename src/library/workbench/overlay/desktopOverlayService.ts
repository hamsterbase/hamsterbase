import { randomUuid } from '@/base/utils/randomUuid';
import { Emitter, type Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';

export type DesktopOverlayType = 'dialog' | 'menu' | 'toast';

export interface DesktopOverlayInitOptions {
  readonly type: DesktopOverlayType;
  readonly instanceId: string;
  readonly index: number;
}

export interface DesktopOverlayService {
  readonly _serviceBrand: undefined;
  readonly onOverlayChange: Event<void>;
  getOverlay<T extends IDisposable>(id: string): T | null;
  createOverlay(
    type: DesktopOverlayType,
    id: string,
    creator: (options: DesktopOverlayInitOptions) => IDisposable,
  ): void;
  removeOverlay(instanceId: string): void;
  isTopOverlay(controller: IDisposable): boolean;
}

export const IDesktopOverlayService = createDecorator<DesktopOverlayService>(
  'hamsterbase.desktopOverlayService',
);

interface DesktopOverlayRecord {
  readonly controller: IDisposable;
  readonly type: DesktopOverlayType;
  readonly instanceId: string;
  readonly index: number;
}

export class WorkbenchDesktopOverlayService implements DesktopOverlayService {
  readonly _serviceBrand = undefined;
  private readonly overlays = new Map<string, DesktopOverlayRecord>();
  private readonly overlayChangeEmitter = new Emitter<void>();
  readonly onOverlayChange = this.overlayChangeEmitter.event;

  isTopOverlay(controller: IDisposable): boolean {
    const top = [...this.overlays.values()].reduce<DesktopOverlayRecord | undefined>(
      (current, record) => (!current || record.index > current.index ? record : current),
      undefined,
    );
    return top?.controller === controller;
  }

  getOverlay<T extends IDisposable>(id: string): T | null {
    return (this.overlays.get(id)?.controller as T | undefined) ?? null;
  }

  createOverlay(
    type: DesktopOverlayType,
    id: string,
    creator: (options: DesktopOverlayInitOptions) => IDisposable,
  ): void {
    const instanceId = randomUuid();
    const index = this.nextIndex(type);
    const controller = creator({ type, instanceId, index });
    const previous = this.overlays.get(id);
    this.overlays.set(id, { controller, type, instanceId, index });
    previous?.controller.dispose();
    this.overlayChangeEmitter.fire();
  }

  removeOverlay(instanceId: string): void {
    const id = [...this.overlays].find(([, value]) => value.instanceId === instanceId)?.[0];
    if (!id) return;
    const record = this.overlays.get(id)!;
    this.overlays.delete(id);
    record.controller.dispose();
    this.overlayChangeEmitter.fire();
  }

  private nextIndex(type: DesktopOverlayType): number {
    const indices = [...this.overlays.values()]
      .filter((value) => value.type === type)
      .map((value) => value.index + 2);
    return Math.max(desktopOverlayBaseIndex(type), ...indices);
  }
}

function desktopOverlayBaseIndex(type: DesktopOverlayType): number {
  switch (type) {
    case 'dialog':
      return 1000;
    case 'toast':
      return 1500;
    case 'menu':
      return 2000;
  }
}
