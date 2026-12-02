import { SessionFlag } from '@/base/browser/SessionFlag';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import type { LibraryConfiguration, WebLibraryConfigurationStore } from './libraryConfiguration';

export type WebLibraryTarget =
  | { mode: 'normal'; library: LibraryConfiguration }
  | { mode: 'experience' };

/** 决定启动哪个应用，并记录应用之间的切换请求。 */
export class BrowserLaunchService implements LibraryNavigationService {
  private readonly initializationRequested = new SessionFlag(
    'hamsterbase.initialization.requested',
  );
  private readonly experienceRequested = new SessionFlag('hamsterbase.experience.requested');

  constructor(readonly libraryInitialization: WebLibraryConfigurationStore) {}

  async resolve(): Promise<WebLibraryTarget | undefined> {
    // 体验模式的数据只在内存中，标记只生效一次，刷新后回到初始化入口。
    if (this.experienceRequested.get()) {
      this.experienceRequested.clear();
      return { mode: 'experience' };
    }
    const library = await this.libraryInitialization.current();
    if (!library || this.initializationRequested.get()) {
      return undefined;
    }
    return { mode: 'normal', library };
  }

  async openPicker(): Promise<void> {
    this.initializationRequested.set();
    window.location.reload();
  }

  async enterExperience(): Promise<void> {
    this.experienceRequested.set();
    window.location.reload();
  }

  async open(id: string): Promise<void> {
    await this.libraryInitialization.current(id);
    this.finishInitialization();
  }

  finishInitialization(): void {
    this.initializationRequested.clear();
    window.location.reload();
  }
}
