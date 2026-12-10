import { downloadRecoveryFile } from '@/base/browser/downloadRecoveryFile';
import { errorMessage } from '@/base/utils/error';
import { Emitter } from '@hamsterbase/foundation/event';
import type { GoogleDriveTokens } from '@/core/googleDrive';
import type { S3StorageConnection } from '@/core/storageConnection';
import type {
  CreateGoogleDriveLibraryRequest,
  CreateLibraryRequest,
  WebLibraryConfigurationStore,
  RestoreGoogleDriveLibraryRequest,
  RestoreLibraryRequest,
} from '@/apps/web/services/libraryConfiguration';
import type { AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { authorizeGoogleDrive } from '@/services/synapse/common/googleDriveOAuth';

import type { WebLibrarySetupService, LibraryInitializationState } from './webLibrarySetupService';

/** 初始化应用的 library 配置状态；创建时读取一次，删除后刷新。 */
export class LibraryInitializationModel implements WebLibrarySetupService {
  private readonly status: LibraryInitializationState = { libraries: [], loading: true };
  get state(): Readonly<LibraryInitializationState> {
    return this.status;
  }
  private readonly changeEmitter = new Emitter<void>();
  readonly onDidChange = this.changeEmitter.event;

  constructor(
    private readonly libraryInitialization: WebLibraryConfigurationStore,
    private readonly finish: () => void,
    private readonly openExperience: () => Promise<void>,
    private readonly analytics: AnalyticsService,
  ) {
    void this.refresh();
  }

  readonly enterExperience = async (): Promise<void> => {
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'experience',
      storage: 'memory',
    });
    await this.openExperience();
  };

  readonly refresh = async (): Promise<void> => {
    this.status.error = undefined;
    this.status.loading = true;
    this.changeEmitter.fire();
    try {
      this.status.libraries = await this.libraryInitialization.list();
    } catch (cause) {
      this.status.error = errorMessage(cause);
    }
    this.status.loading = false;
    this.changeEmitter.fire();
  };

  readonly downloadRecoveryFile = downloadRecoveryFile;

  readonly prepare = (storage: S3StorageConnection): Promise<string> =>
    this.libraryInitialization.prepare(storage);

  readonly create = async (request: CreateLibraryRequest): Promise<void> => {
    await this.libraryInitialization.create(request);
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'create',
      storage: 's3',
    });
    this.finish();
  };

  readonly restore = async (request: RestoreLibraryRequest): Promise<void> => {
    await this.libraryInitialization.restore(request);
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'restore',
      storage: 's3',
      method: request.viaPair ? 'pair' : 'manual',
    });
    this.finish();
  };

  readonly authorizeGoogleDrive = (signal?: AbortSignal): Promise<GoogleDriveTokens> =>
    authorizeGoogleDrive({ openMode: 'popup', signal });

  readonly createGoogleDrive = async (request: CreateGoogleDriveLibraryRequest): Promise<void> => {
    await this.libraryInitialization.createGoogleDrive(request);
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'create',
      storage: 'google-drive',
      method: 'oauth',
    });
    this.finish();
  };

  readonly listGoogleDriveLibraries = (tokens: GoogleDriveTokens) =>
    this.libraryInitialization.listGoogleDriveLibraries(tokens);

  readonly restoreGoogleDrive = async (
    request: RestoreGoogleDriveLibraryRequest,
  ): Promise<void> => {
    await this.libraryInitialization.restoreGoogleDrive(request);
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'restore',
      storage: 'google-drive',
      method: 'oauth',
    });
    this.finish();
  };

  readonly remove = async (libraryId: string): Promise<void> => {
    await this.libraryInitialization.delete(libraryId);
    await this.refresh();
  };
}
