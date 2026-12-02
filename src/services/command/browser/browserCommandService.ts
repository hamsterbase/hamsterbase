import { localize } from '@/base/locales/nls';
import {
  CommandsRegistry,
  type ICommandEvent,
  type ICommandService,
} from '@hamsterbase/foundation/commands';
import { Emitter, type Event } from '@hamsterbase/foundation/event';
import {
  IInstantiationService,
  type IInstantiationService as InstantiationService,
} from '@hamsterbase/foundation/instantiation';

export class BrowserCommandService implements ICommandService {
  readonly _serviceBrand = undefined;

  private readonly willExecuteCommandEmitter = new Emitter<ICommandEvent>();
  private readonly didExecuteCommandEmitter = new Emitter<ICommandEvent>();

  readonly onWillExecuteCommand: Event<ICommandEvent> = this.willExecuteCommandEmitter.event;
  readonly onDidExecuteCommand: Event<ICommandEvent> = this.didExecuteCommandEmitter.event;

  constructor(@IInstantiationService private readonly instantiationService: InstantiationService) {}

  executeCommand<T>(commandId: string, ...args: unknown[]): Promise<T | undefined> {
    const command = CommandsRegistry.getCommand(commandId);
    if (!command) {
      return Promise.reject(new Error(localize('error.commandNotFound', { commandId })));
    }

    try {
      this.willExecuteCommandEmitter.fire({ commandId, args });
      const result = this.instantiationService.invokeFunction(command.handler, ...args);
      this.didExecuteCommandEmitter.fire({ commandId, args });
      return Promise.resolve(result as T | undefined);
    } catch (error) {
      return Promise.reject(error);
    }
  }
}
