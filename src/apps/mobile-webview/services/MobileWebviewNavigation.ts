import { localize } from '@/base/locales/nls';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import type { PrivateLibraryRegistry } from './privateLibraryRegistry';

export class MobileWebviewNavigation implements LibraryNavigationService {
  private changing = false;
  constructor(
    private readonly registry: PrivateLibraryRegistry,
    private readonly flush: () => Promise<void>,
    private readonly close: () => Promise<void>,
  ) {}

  get isChanging() {
    return this.changing;
  }

  open(id: string) {
    return this.change(() => this.registry.select(id));
  }
  openPicker() {
    return this.change(() => this.registry.select());
  }

  async change(save: () => Promise<void>) {
    if (this.changing) throw new Error(localize('error.libraryOperationInProgress'));
    this.changing = true;
    const root = document.getElementById('root');
    if (root) root.inert = true;
    try {
      await this.flush();
      await save();
      await this.close();
      window.history.replaceState(null, '', '/');
      window.location.reload();
    } catch (error) {
      if (root) root.inert = false;
      this.changing = false;
      throw error;
    }
  }
}
