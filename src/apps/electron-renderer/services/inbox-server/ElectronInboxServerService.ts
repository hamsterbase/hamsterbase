import { Emitter } from '@hamsterbase/foundation/event';
import type { InboxServerState } from '@/core/inboxServer';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { InboxServerService } from './inboxServerService';

export class ElectronInboxServerService implements InboxServerService {
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  state!: InboxServerState;

  private constructor(private readonly bridge: ElectronBridge) {
    bridge.inboxServer.onChange((state) => {
      this.state = state;
      this.changed.fire();
    });
  }

  static async create(bridge: ElectronBridge) {
    const service = new ElectronInboxServerService(bridge);
    const initial = await bridge.inboxServer.getState();
    // 已收到广播时保留较新的状态。
    service.state ??= initial;
    return service;
  }

  private apply(state: InboxServerState) {
    this.state = state;
    this.changed.fire();
    return state;
  }

  async setEnabled(enabled: boolean) {
    return this.apply(await this.bridge.inboxServer.setEnabled(enabled));
  }

  async regenerateToken() {
    return this.apply(await this.bridge.inboxServer.regenerateToken());
  }
}
