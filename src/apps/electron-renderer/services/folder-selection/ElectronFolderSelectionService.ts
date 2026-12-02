import { Emitter } from '@hamsterbase/foundation/event';
import { errorMessage } from '@/base/utils/error';
import type { RecentFolder } from '@/core/folderLibrary';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { FolderSelectionService } from './folderSelectionService';

export class ElectronFolderSelectionService implements FolderSelectionService {
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  recent: readonly RecentFolder[] = [];
  error?: string;
  private revision = 0;

  constructor(
    private readonly bridge: ElectronBridge,
    private readonly onError?: (message: string) => void,
  ) {
    bridge.onChange((change) => {
      if (change === 'libraries') void this.refresh();
    });
  }

  async refresh(): Promise<void> {
    const revision = ++this.revision;
    try {
      const entries = await this.bridge.folders.list();
      if (revision !== this.revision) return;
      this.recent = entries;
      this.error = undefined;
    } catch (cause) {
      if (revision !== this.revision) return;
      this.error = errorMessage(cause);
      this.onError?.(this.error);
    }
    this.changed.fire();
  }
  pickExisting() {
    return this.bridge.folders.pickExisting();
  }
}
