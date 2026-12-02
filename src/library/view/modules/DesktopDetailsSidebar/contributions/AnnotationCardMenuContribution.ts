import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { localize } from '@/base/locales/nls';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { createElement } from 'react';
import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { openDesktopToast } from '@/library/view/overlays/DesktopToast/openDesktopToast';
import { IMenuService, type MenuService } from '@/library/workbench/actions/menuService';

/** 批注卡片菜单：复制批注、复制备注、编辑备注与删除。 */
export class AnnotationCardMenuContribution {
  constructor(@IMenuService menuService: MenuService) {
    const menu = desktopMenus.annotationCard;
    const icon = (component: typeof Copy) =>
      createElement(component, { size: 16, strokeWidth: 1.5 });
    menuService.registerAction({
      id: 'copy',
      menu,
      order: 10,
      label: () => localize('annotation.copy'),
      title: () => localize('annotation.copy'),
      icon: icon(Copy),
      keepOpen: true,
      enabled: (context) => !context.busy,
      run: (accessor, context) => {
        // accessor 只在调用期间有效，异步完成后通过 instantiation service 打开提示。
        const clipboard = accessor.get(IClipboardService);
        const instantiationService = accessor.get(IInstantiationService);
        return context.run(async () => {
          await clipboard.writeText(context.annotation.text);
          context.closeMenu();
          instantiationService.invokeFunction((current) =>
            openDesktopToast(current, { message: localize('annotation.copied') }),
          );
        });
      },
    });
    menuService.registerAction({
      id: 'copy-note',
      menu,
      order: 20,
      label: () => localize('annotation.copyNote'),
      title: () => localize('annotation.copyNote'),
      icon: icon(Copy),
      keepOpen: true,
      visible: (context) => Boolean(context.annotation.note.trim()),
      enabled: (context) => !context.busy,
      run: (accessor, context) => {
        // accessor 只在调用期间有效，异步完成后通过 instantiation service 打开提示。
        const clipboard = accessor.get(IClipboardService);
        const instantiationService = accessor.get(IInstantiationService);
        return context.run(async () => {
          await clipboard.writeText(context.annotation.note);
          context.closeMenu();
          instantiationService.invokeFunction((current) =>
            openDesktopToast(current, { message: localize('annotation.noteCopied') }),
          );
        });
      },
    });
    menuService.registerAction({
      id: 'edit',
      menu,
      order: 30,
      label: () => localize('annotation.editNote'),
      title: () => localize('annotation.editNote'),
      icon: icon(Pencil),
      enabled: (context) => !context.busy,
      run: (_accessor, context) => context.startEdit(),
    });
    menuService.registerAction({
      id: 'delete',
      menu,
      order: 40,
      label: () => localize('annotation.delete'),
      title: () => localize('annotation.delete'),
      icon: icon(Trash2),
      danger: true,
      enabled: (context) => !context.busy,
      run: (_accessor, context) => context.run(() => context.delete()),
    });
  }
}
