import { ILayoutService, type LayoutService } from '@hamsterbase/workbench';
import { desktopParts } from './desktopParts';

/** 声明各区域的默认开合与宽度。 */
export class DesktopLayoutContribution {
  constructor(@ILayoutService layoutService: LayoutService) {
    layoutService.registerPart(desktopParts.primarySidebar, { visible: true, size: 244 });
    layoutService.registerPart(desktopParts.webpageList, { visible: true, size: 260 });
    layoutService.registerPart(desktopParts.ebookList, { visible: true, size: 260 });
    layoutService.registerPart(desktopParts.details, { visible: false });
  }
}
