import { Emitter } from '@hamsterbase/foundation/event';
import { IContextKeyService } from '@hamsterbase/foundation/contextkey';
import { toDisposable, type IDisposable } from '@hamsterbase/foundation/lifecycle';
import type { MenuAction, MenuId, MenuService } from './menuService';

export class BrowserMenuService implements MenuService {
  declare readonly _serviceBrand: undefined;
  private readonly changed = new Emitter<string>();
  readonly onDidChange = this.changed.event;
  private readonly actions = new Map<string, MenuAction<unknown>[]>();

  constructor(@IContextKeyService private readonly contextKeyService: IContextKeyService) {}

  registerAction<C>(action: MenuAction<C>): IDisposable {
    const list = this.actions.get(action.menu.id) ?? [];
    const stored = action as unknown as MenuAction<unknown>;
    list.push(stored);
    list.sort((a, b) => a.order - b.order);
    this.actions.set(action.menu.id, list);
    this.changed.fire(action.menu.id);
    return toDisposable(() => {
      const index = list.indexOf(stored);
      if (index >= 0) {
        list.splice(index, 1);
        this.changed.fire(action.menu.id);
      }
    });
  }

  getActions<C>(menu: MenuId<C>): readonly MenuAction<C>[] {
    return ((this.actions.get(menu.id) ?? []) as unknown as readonly MenuAction<C>[]).filter(
      (action) => this.contextKeyService.contextMatchesRules(action.when),
    );
  }
}
