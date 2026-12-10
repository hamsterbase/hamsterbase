import { localize } from '@/base/locales/nls';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import type { PrivateLibraryRegistry } from './privateLibraryRegistry';

export class MobileWebviewNavigation implements LibraryNavigationService {
  private changing = false;
  constructor(
    private readonly registry: PrivateLibraryRegistry,
    private readonly flush: () => Promise<void>,
    private readonly close: () => Promise<void>,
    private readonly prepareSwitch?: () => (() => void) | undefined,
  ) {}

  get isChanging() {
    return this.changing;
  }

  open(id: string) {
    return this.change(() => this.registry.select(id), true);
  }
  openPicker() {
    return this.change(() => this.registry.select(), true);
  }

  async change(save: () => Promise<void>, abortCloud = false) {
    if (this.changing) throw new Error(localize('error.libraryOperationInProgress'));
    this.changing = true;
    const root = document.getElementById('root');
    if (root) root.inert = true;
    let restoreCloud: (() => void) | undefined;
    try {
      restoreCloud = abortCloud ? this.prepareSwitch?.() : undefined;
      await this.flush();
      await save();
      await this.close();
      window.history.replaceState(null, '', '/');
      window.location.reload();
    } catch (error) {
      restoreCloud?.();
      if (root) root.inert = false;
      this.changing = false;
      throw error;
    }
  }
}
