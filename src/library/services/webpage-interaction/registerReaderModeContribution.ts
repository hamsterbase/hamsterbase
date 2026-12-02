import { ContextKeyExpr, InputFocusedContext } from '@hamsterbase/foundation/contextkey';
import { KeybindingsRegistry, KeybindingWeight, KeyCode } from '@hamsterbase/foundation/keybinding';
import {
  IWebpageInteractionService,
  ReaderModeAvailableContext,
  TOGGLE_READER_MODE_COMMAND_ID,
  TOGGLE_TRANSLATION_COMMAND_ID,
} from '@/library/services/webpage-interaction/webpageInteractionService';

/** 注册 R：在快照与阅读模式之间切换；输入时不生效。 */
export function registerReaderModeContribution(): void {
  KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: TOGGLE_READER_MODE_COMMAND_ID,
    weight: KeybindingWeight.WorkbenchContrib,
    when: ContextKeyExpr.and(ReaderModeAvailableContext, InputFocusedContext.toNegated()),
    primary: KeyCode.KeyR,
    handler: (accessor) => accessor.get(IWebpageInteractionService).toggleReaderMode(),
  });
  KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: TOGGLE_TRANSLATION_COMMAND_ID,
    weight: KeybindingWeight.WorkbenchContrib,
    when: ContextKeyExpr.and(ReaderModeAvailableContext, InputFocusedContext.toNegated()),
    primary: KeyCode.KeyT,
    handler: (accessor) => accessor.get(IWebpageInteractionService).toggleTranslation(),
  });
}
