import { Emitter } from '@hamsterbase/foundation/event';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type {
  AppUpdateService,
  AppUpdateState,
} from '@/platform/app-update/common/appUpdateService';

export class ElectronAppUpdateService implements AppUpdateService {
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  state!: AppUpdateState;

  private constructor(private readonly bridge: ElectronBridge) {
    bridge.updates.onChange((state) => {
      this.state = state;
      this.changed.fire();
    });
  }

  static async create(bridge: ElectronBridge) {
    const service = new ElectronAppUpdateService(bridge);
    const initial = await bridge.updates.getState();
    // 已收到广播时保留较新的状态。
    service.state ??= initial;
    return service;
  }

  ignore(version: string) {
    return this.bridge.updates.ignore(version);
  }
  download() {
    return this.bridge.updates.download();
  }
  install() {
    return this.bridge.updates.install();
  }
}
