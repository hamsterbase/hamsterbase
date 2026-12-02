import {
  ICommandService,
  type ICommandService as CommandService,
} from '@hamsterbase/foundation/commands';
import {
  IContextKeyService,
  type IContextKeyService as ContextKeyService,
} from '@hamsterbase/foundation/contextkey';
import { addDisposableListener, EventType } from '@hamsterbase/foundation/dom';
import {
  AbstractKeybindingService,
  KeybindingResolver,
  KeybindingsRegistry,
  KeyCodeChord,
  ResolvedKeybindingItem,
  StandardKeyboardEvent,
  USLayoutResolvedKeybinding,
  type IKeybindingItem,
  type IKeyboardEvent,
  type Keybinding,
  type KeybindingsSchemaContribution,
  type ResolvedKeybinding,
} from '@hamsterbase/foundation/keybinding';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import { OS } from '@hamsterbase/foundation/platform';

export class BrowserKeybindingService extends AbstractKeybindingService {
  private resolver: KeybindingResolver | undefined;

  constructor(
    domNode: HTMLElement,
    @IContextKeyService contextKeyService: ContextKeyService,
    @ICommandService commandService: CommandService,
  ) {
    super(
      contextKeyService,
      commandService,
      () => Disposable.None,
      () => undefined,
    );

    this._register(
      addDisposableListener(domNode, EventType.KEY_DOWN, (event: KeyboardEvent) => {
        const keyboardEvent = new StandardKeyboardEvent(event);
        if (this._dispatch(keyboardEvent, keyboardEvent.target)) {
          keyboardEvent.preventDefault();
          keyboardEvent.stopPropagation();
        }
      }),
    );
    this._register(
      addDisposableListener(domNode, EventType.KEY_UP, (event: KeyboardEvent) => {
        const keyboardEvent = new StandardKeyboardEvent(event);
        if (this._singleModifierDispatch(keyboardEvent, keyboardEvent.target)) {
          keyboardEvent.preventDefault();
        }
      }),
    );
  }

  protected _getResolver(): KeybindingResolver {
    this.resolver ??= new KeybindingResolver(
      this.toResolvedItems(KeybindingsRegistry.getDefaultKeybindings()),
      [],
      (message) => this._log(message),
    );
    return this.resolver;
  }

  protected _documentHasFocus(): boolean {
    return document.hasFocus();
  }

  resolveKeybinding(keybinding: Keybinding): ResolvedKeybinding[] {
    return USLayoutResolvedKeybinding.resolveKeybinding(keybinding, OS);
  }

  resolveKeyboardEvent(keyboardEvent: IKeyboardEvent): ResolvedKeybinding {
    return new USLayoutResolvedKeybinding(
      [
        new KeyCodeChord(
          keyboardEvent.ctrlKey,
          keyboardEvent.shiftKey,
          keyboardEvent.altKey,
          keyboardEvent.metaKey,
          keyboardEvent.keyCode,
        ),
      ],
      OS,
    );
  }

  resolveUserBinding(_userBinding: string): ResolvedKeybinding[] {
    return [];
  }

  registerSchemaContribution(_contribution: KeybindingsSchemaContribution): void {}

  _dumpDebugInfo(): string {
    return '';
  }

  _dumpDebugInfoJSON(): string {
    return '';
  }

  private toResolvedItems(items: IKeybindingItem[]): ResolvedKeybindingItem[] {
    const resolvedItems: ResolvedKeybindingItem[] = [];
    for (const item of items) {
      if (!item.keybinding) {
        resolvedItems.push(
          new ResolvedKeybindingItem(
            undefined,
            item.command,
            item.commandArgs,
            item.when ?? undefined,
            true,
            null,
            false,
          ),
        );
        continue;
      }

      for (const keybinding of USLayoutResolvedKeybinding.resolveKeybinding(item.keybinding, OS)) {
        resolvedItems.push(
          new ResolvedKeybindingItem(
            keybinding,
            item.command,
            item.commandArgs,
            item.when ?? undefined,
            true,
            null,
            false,
          ),
        );
      }
    }
    return resolvedItems;
  }
}
