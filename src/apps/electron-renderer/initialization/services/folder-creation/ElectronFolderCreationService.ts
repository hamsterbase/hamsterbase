import { localize } from '@/base/locales/nls';
import type { FolderCreation } from '@/core/folderLibrary';
import type { GoogleDriveTokens } from '@/core/googleDrive';
import type { S3ConnectionConfig } from '@/core/storageConnection';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { authorizeGoogleDrive } from '@/services/synapse/common/googleDriveOAuth';
import type { FolderCreationService } from './folderCreationService';

export class ElectronFolderCreationService implements FolderCreationService {
  constructor(
    private readonly bridge: ElectronBridge,
    private readonly analytics: AnalyticsService,
  ) {}
  locationNote(folder: string) {
    return folder.includes('Mobile Documents') ? localize('folder.iCloud') : undefined;
  }
  chooseFolder() {
    return this.bridge.folders.chooseFolder();
  }
  validateFolder(name: string) {
    return this.bridge.folders.validateFolder(name);
  }
  prepareS3(connection: S3ConnectionConfig) {
    return this.bridge.folders.prepareS3(connection);
  }
  authorizeGoogleDrive(signal?: AbortSignal) {
    return authorizeGoogleDrive({ openMode: 'tab', signal });
  }
  listGoogleDriveLibraries(tokens: GoogleDriveTokens) {
    return this.bridge.folders.listGoogleDriveLibraries(tokens);
  }
  exportRecoveryFile(phrase: string) {
    return this.bridge.folders.exportPreparedRecoveryFile(phrase);
  }
  async create(options: FolderCreation) {
    await this.bridge.folders.create(options);
    if (options.googleDrive) {
      this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
        action: options.googleDriveRestore ? 'restore' : 'create',
        storage: 'google-drive',
        method: 'oauth',
      });
    } else if (options.connection) {
      const restore = Boolean(options.recoveryPhrase);
      this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
        action: restore ? 'restore' : 'create',
        storage: 's3',
        ...(restore ? { method: options.viaPair ? 'pair' : 'manual' } : {}),
      });
    } else {
      this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
        action: 'create',
        storage: 'folder',
      });
    }
  }
}
