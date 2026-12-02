import {
  IContextKeyService,
  InputFocusedContext,
  type IContextKeyService as ContextKeyService,
} from '@hamsterbase/foundation/contextkey';
import { IKeybindingService } from '@hamsterbase/foundation/keybinding';

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * 首屏前创建快捷键服务，开始监听键盘事件；
 * 同时维护 inputFocus，让单键快捷键在输入时不生效。
 */
export class KeybindingContribution {
  constructor(
    @IKeybindingService _keybindingService: IKeybindingService,
    @IContextKeyService contextKeyService: ContextKeyService,
  ) {
    const inputFocused = InputFocusedContext.bindTo(contextKeyService);
    const update = () => {
      const active = document.activeElement;
      inputFocused.set(active instanceof Element && active.matches(EDITABLE));
    };
    // 焦点离开时 activeElement 尚未更新，等本轮事件结束后再读取。
    window.addEventListener('focusin', update);
    window.addEventListener('focusout', () => queueMicrotask(update));
    update();
  }
}
