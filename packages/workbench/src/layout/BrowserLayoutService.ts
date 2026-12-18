import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import type { LayoutService, PartChange, PartState } from './layoutService';

export class BrowserLayoutService extends Disposable implements LayoutService {
  declare readonly _serviceBrand: undefined;
  private readonly parts = new Map<string, PartState>();
  private readonly changeEmitter = this._register(new Emitter<PartChange>());
  readonly onDidChangePart = this.changeEmitter.event;
  private readonly defaults = new Map<string, PartState>();

  registerPart(id: string, initial: PartState): void {
    this.defaults.set(id, initial);
    if (!this.parts.has(id)) this.write(id, initial);
  }

  getPart(id: string): PartState {
    return this.parts.get(id) ?? this.defaults.get(id) ?? { visible: true };
  }

  setVisible(id: string, visible: boolean): void {
    if (this.getPart(id).visible !== visible) this.write(id, { ...this.getPart(id), visible });
  }

  setSize(id: string, size: number): void {
    if (this.getPart(id).size !== size) this.write(id, { ...this.getPart(id), size });
  }

  reset(ids: readonly string[]): void {
    const changes: PartChange[] = [];
    for (const id of ids) {
      const initial = this.defaults.get(id);
      if (initial) {
        const change = this.updatePart(id, initial);
        if (change) changes.push(change);
      }
    }
    for (const change of changes) this.changeEmitter.fire(change);
  }

  private write(id: string, part: PartState): void {
    const change = this.updatePart(id, part);
    if (change) this.changeEmitter.fire(change);
  }

  private updatePart(id: string, part: PartState): PartChange | undefined {
    const current = this.parts.get(id);
    if (current && current.visible === part.visible && current.size === part.size) return;
    this.parts.set(id, part);
    return { id, visibilityChanged: current?.visible !== part.visible };
  }
}
