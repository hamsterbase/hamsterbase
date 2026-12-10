import { Emitter } from '@hamsterbase/foundation/event';
import type { DesktopPreferencesState } from '@/core/desktopPreferences';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { DesktopPreferencesService } from './desktopPreferencesService';

export class ElectronDesktopPreferencesService implements DesktopPreferencesService {
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  state!: DesktopPreferencesState;

  private constructor(private readonly bridge: ElectronBridge) {
    bridge.desktopPreferences.onChange((state) => {
      this.state = state;
      this.changed.fire();
    });
  }

  static async create(bridge: ElectronBridge) {
    const service = new ElectronDesktopPreferencesService(bridge);
    const initial = await bridge.desktopPreferences.getState();
    // 已收到广播时保留较新的状态。
    service.state ??= initial;
    return service;
  }

  private apply(state: DesktopPreferencesState) {
    this.state = state;
    this.changed.fire();
    return state;
  }

  async setOpenAtLogin(enabled: boolean) {
    return this.apply(await this.bridge.desktopPreferences.setOpenAtLogin(enabled));
  }

  async setMinimizeToTray(enabled: boolean) {
    return this.apply(await this.bridge.desktopPreferences.setMinimizeToTray(enabled));
  }
}
