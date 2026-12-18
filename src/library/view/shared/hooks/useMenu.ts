import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { errorMessage } from '@hamsterbase/base';
import type { MenuItem } from '@hamsterbase-modules/ui';
import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import type { ReactNode } from 'react';
import { IMenuService, type MenuId } from '@hamsterbase/workbench';
import { useService } from '@/base/react/useService';

/** 把菜单中已注册的 Action 转成 Menu 组件的菜单项。 */
export function useMenu<C>(menu: MenuId<C>, context: C): MenuItem[] {
  return useMenuItems(menu)(context);
}

export function useMenuItems<C>(menu: MenuId<C>): (context: C) => MenuItem[] {
  const commands = useService(ICommandService);
  const menuService = useService(IMenuService);
  const instantiationService = useService(IInstantiationService);
  useWatchEvent(menuService.onDidChange, (id) => id === menu.id);
  const actions = menuService.getActions(menu);
  return (context) =>
    actions
      .filter((action) => action.visible?.(context) ?? true)
      .flatMap((action): MenuItem[] => {
        const common = {
          id: action.id,
          label: action.label(context),
          icon: action.icon as ReactNode,
          title: action.title?.(context),
          'aria-label': action.ariaLabel?.(context),
          'data-testid': action.testId,
          disabled: action.enabled ? !action.enabled(context) : undefined,
          danger: action.danger,
          closeOnSelect: action.keepOpen ? false : undefined,
        };
        const select = async (event: unknown) => {
          try {
            await instantiationService.invokeFunction((accessor) =>
              action.run(accessor, context, event),
            );
          } catch (error) {
            await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
              variant: 'error',
              message: errorMessage(error),
            });
          }
        };
        const item: MenuItem = action.href
          ? {
              ...common,
              type: 'link',
              href: action.href(context),
              onSelect: select,
            }
          : { ...common, onSelect: select };
        return action.separatorBefore
          ? [{ id: action.id + '-separator', type: 'separator' }, item]
          : [item];
      });
}
