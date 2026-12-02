import { ContextKeyExpr } from '@hamsterbase/foundation/contextkey';
import { KeybindingsRegistry, KeybindingWeight, KeyCode } from '@hamsterbase/foundation/keybinding';
import {
  IWebpageListNavigationService,
  WebpageListFocus,
  WebpageListHasCurrent,
  WebpageListHasNext,
  WebpageListHasPrevious,
} from '@/library/services/webpage-list/common/webpageListNavigationService';

/** 注册网页列表的方向键与回车快捷键；只在列表获得焦点时生效。 */
export function registerWebpageListNavigationContribution(): void {
  KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'hamsterbase.webpageList.selectNext',
    weight: KeybindingWeight.WorkbenchContrib + 5,
    when: ContextKeyExpr.and(WebpageListFocus, WebpageListHasNext),
    primary: KeyCode.DownArrow,
    handler: (accessor) => accessor.get(IWebpageListNavigationService).selectNext(),
  });

  KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'hamsterbase.webpageList.selectPrevious',
    weight: KeybindingWeight.WorkbenchContrib + 5,
    when: ContextKeyExpr.and(WebpageListFocus, WebpageListHasPrevious),
    primary: KeyCode.UpArrow,
    handler: (accessor) => accessor.get(IWebpageListNavigationService).selectPrevious(),
  });

  KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'hamsterbase.webpageList.openCurrent',
    weight: KeybindingWeight.WorkbenchContrib + 5,
    when: ContextKeyExpr.and(WebpageListFocus, WebpageListHasCurrent),
    primary: KeyCode.Enter,
    handler: (accessor) => accessor.get(IWebpageListNavigationService).openCurrent(),
  });
}
