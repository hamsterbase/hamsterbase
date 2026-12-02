import { Emitter } from '@hamsterbase/foundation/event';
import { IContextKeyService } from '@hamsterbase/foundation/contextkey';
import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { Disposable, toDisposable, type IDisposable } from '@hamsterbase/foundation/lifecycle';
import { ILayoutService, type LayoutService } from '@/library/workbench/layout/layoutService';
import type { ViewDescriptor, ViewId, ViewsService } from './viewsService';

export class BrowserViewsService extends Disposable implements ViewsService {
  declare readonly _serviceBrand: undefined;
  private readonly instances = new Map<string, IDisposable>();
  private readonly activeViews = new Map<string, string>();
  private readonly viewsEmitter = this._register(new Emitter<void>());
  readonly onDidChangeViews = this.viewsEmitter.event;
  private readonly activeViewEmitter = this._register(new Emitter<string>());
  readonly onDidChangeActiveView = this.activeViewEmitter.event;
  private readonly descriptors = new Map<string, ViewDescriptor<IDisposable>>();
  private readonly partDefaults = new Map<string, string>();
  private reconcileScheduled = false;
  private disposed = false;

  constructor(
    @IContextKeyService private readonly contextKeyService: IContextKeyService,
    @IInstantiationService private readonly instantiationService: IInstantiationService,
    @ILayoutService private readonly layoutService: LayoutService,
  ) {
    super();
    // context key 可能在其他 service 构造期间变化，合并到微任务中再创建视图，避免递归实例化。
    this._register(this.contextKeyService.onDidChangeContext(() => this.scheduleReconcile()));
    this._register(
      toDisposable(() => {
        this.disposed = true;
        this.closeAll();
      }),
    );
  }

  registerView<T extends IDisposable>(id: ViewId<T>, descriptor: ViewDescriptor<T>): IDisposable {
    this.descriptors.set(id.id, descriptor);
    this.reconcile();
    return toDisposable(() => {
      this.descriptors.delete(id.id);
      this.reconcile();
    });
  }

  registerPartDefault(part: string, viewId: string): void {
    this.partDefaults.set(part, viewId);
    if (!this.getActiveView(part)) this.setActiveView(part, viewId);
  }

  getView<T extends IDisposable>(id: ViewId<T>): T | undefined {
    return this.instances.get(id.id) as T | undefined;
  }

  async openView<T extends IDisposable>(id: ViewId<T>): Promise<T | undefined> {
    const view = this.getView(id);
    const part = this.descriptors.get(id.id)?.part;
    if (!view) return undefined;
    if (part) {
      this.setActiveView(part, id.id);
      this.layoutService.setVisible(part, true);
    }
    return view;
  }

  getActiveView(part: string): string | undefined {
    return this.activeViews.get(part);
  }

  setActiveView(part: string, viewId: string): void {
    if (this.getActiveView(part) === viewId) return;
    this.activeViews.set(part, viewId);
    this.activeViewEmitter.fire(part);
  }

  private scheduleReconcile(): void {
    if (this.reconcileScheduled) return;
    this.reconcileScheduled = true;
    queueMicrotask(() => {
      this.reconcileScheduled = false;
      if (!this.disposed) this.reconcile();
    });
  }

  /** 按显示条件创建或关闭视图；关闭时先移除引用再 dispose。 */
  private reconcile(): void {
    const instances = this.instances;
    let created = false;
    const closed: IDisposable[] = [];
    for (const [id, descriptor] of this.descriptors) {
      const available = this.contextKeyService.contextMatchesRules(descriptor.when);
      const instance = instances.get(id);
      if (available && !instance) {
        created = true;
        instances.set(id, this.instantiationService.createInstance(descriptor.ctor));
      } else if (!available && instance) {
        instances.delete(id);
        closed.push(instance);
      }
    }
    for (const id of instances.keys()) {
      if (!this.descriptors.has(id)) {
        closed.push(instances.get(id)!);
        instances.delete(id);
      }
    }
    if (!created && !closed.length) return;
    for (const [part, viewId] of this.partDefaults) {
      const partAvailable = [...instances.keys()].some(
        (id) => this.descriptors.get(id)?.part === part,
      );
      if (!partAvailable) this.setActiveView(part, viewId);
    }
    this.viewsEmitter.fire();
    for (const view of closed) view.dispose();
  }

  private closeAll(): void {
    const views = [...this.instances.values()];
    this.instances.clear();
    this.activeViews.clear();
    for (const view of views) view.dispose();
  }
}
