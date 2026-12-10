import { Emitter } from '@hamsterbase/foundation/event';
import type { LegacyFolderImportState } from '@/core/legacyFolderImport';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { LegacyFolderImportService } from '@/platform/legacy-folder-import/common/legacyFolderImportService';

export class ElectronLegacyFolderImportService implements LegacyFolderImportService {
  readonly _serviceBrand = undefined;
  private readonly progress = new Emitter<LegacyFolderImportState>();
  readonly onProgress = this.progress.event;

  constructor(private readonly bridge: ElectronBridge) {
    bridge.legacyFolderImport.onChange((state) => {
      this.progress.fire(state);
    });
  }

  chooseFolder(): Promise<string | undefined> {
    return this.bridge.legacyFolderImport.chooseFolder();
  }

  start(folder: string): Promise<LegacyFolderImportState> {
    return this.bridge.legacyFolderImport.start(folder);
  }

  stop(): Promise<void> {
    return this.bridge.legacyFolderImport.stop();
  }
}
