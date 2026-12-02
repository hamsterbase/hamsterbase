import { createElement } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Languages,
  Link2,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { localize } from '@/base/locales/nls';
import { parseHttpUrl } from '@/core/webpageUrl';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import {
  IWebpageInteractionService,
  TOGGLE_TRANSLATION_COMMAND_ID,
} from '@/library/services/webpage-interaction/webpageInteractionService';
import { IMenuService, type MenuService } from '@/library/workbench/actions/menuService';

export class WebpageMenuContribution {
  constructor(@IMenuService menus: MenuService) {
    const menu = desktopMenus.webpageActions;
    const icon = (component: typeof Download) =>
      createElement(component, { size: 14, strokeWidth: 1.5 });
    menus.registerAction({
      menu,
      id: 'read',
      order: 1,
      visible: (c) => c.row,
      label: (c) => localize(c.webpage.isRead ? 'library.markUnread' : 'library.markRead'),
      icon: icon(Check),
      run: (a, c) => a.get(IWebpageService).updateReadState(!c.webpage.isRead, c.webpage.id),
    });
    menus.registerAction({
      menu,
      id: 'favorite',
      order: 2,
      visible: (c) => c.row,
      label: (c) =>
        localize(c.webpage.isFavorite ? 'library.removeFavorite' : 'library.addFavorite'),
      icon: icon(Star),
      run: (a, c) => a.get(IWebpageService).updateFavorite(!c.webpage.isFavorite, c.webpage.id),
    });
    menus.registerAction({
      menu,
      id: 'open-original',
      order: 3,
      enabled: (c) => Boolean(parseHttpUrl(c.webpage.url)),
      label: () => localize('webpage.openOriginal'),
      icon: icon(ExternalLink),
      run: (a, c) => a.get(IWebpageInteractionService).openOriginal(c.webpage.url),
    });
    menus.registerAction({
      menu,
      id: 'copy-url',
      order: 4,
      enabled: (c) => Boolean(parseHttpUrl(c.webpage.url)),
      label: () => localize('webpage.copyUrl'),
      icon: icon(Link2),
      run: (a, c) => a.get(IWebpageInteractionService).copyOriginalLink(c.webpage.url),
    });
    menus.registerAction({
      menu,
      id: 'export',
      visible: (c) => c.webpage.fileType !== 'url',
      order: 5,
      label: () => localize('snapshot.export'),
      icon: icon(Download),
      run: (a, c) => a.get(IWebpageInteractionService).exportSnapshot(c.webpage.id),
    });
    menus.registerAction({
      menu,
      id: 'toggle-translation',
      order: 6,
      separatorBefore: true,
      visible: (c) => Boolean(c.translation),
      enabled: (c) => !c.translation?.disabled,
      label: (c) => localize(c.translation?.active ? 'translation.off' : 'translation.start'),
      title: (c) =>
        c.translation?.disabled
          ? localize('translation.readerOnly')
          : `${localize(c.translation?.active ? 'translation.off' : 'translation.start')} (T)`,
      icon: icon(Languages),
      run: (a) => a.get(ICommandService).executeCommand(TOGGLE_TRANSLATION_COMMAND_ID),
    });
    menus.registerAction({
      menu,
      id: 'translation-options',
      order: 7,
      visible: (c) => Boolean(c.translation),
      label: () => localize('translation.options'),
      icon: icon(SlidersHorizontal),
      run: (_a, c) => c.translation?.openOptions(),
    });
    menus.registerAction({
      menu,
      id: 'delete',
      order: 8,
      separatorBefore: true,
      visible: (c) => !c.deleted,
      label: () => localize('webpage.delete'),
      icon: icon(Trash2),
      danger: true,
      run: (a, c) => a.get(IWebpageInteractionService).requestDeleteWebpage(c.webpage.id),
    });
  }
}
