import { Emitter } from '@hamsterbase/foundation/event';
import { errorMessage } from '@/base/utils/error';
import type { S3StorageConnection } from '@/core/storageConnection';
import type {
  MobileCreateLibraryInput,
  MobileGoogleDriveLibraryInput,
  MobileRestoreGoogleDriveLibraryInput,
  MobileRestoreLibraryInput,
  MobileSetupService,
  MobileSetupState,
} from '@/mobile/services/setup/mobileSetupService';
import type { WebLibraryConfigurationStore } from '@/apps/web/services/libraryConfiguration';
import type { GoogleDriveTokens } from '@/core/googleDrive';
import type { AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { authorizeGoogleDrive } from '@/services/synapse/common/googleDriveOAuth';

/** 浏览器端移动端资料库初始化服务。 */
export class BrowserMobileSetupService implements MobileSetupService {
  private readonly status: {
    libraries: MobileSetupState['libraries'];
    loading: boolean;
    error?: string;
  } = {
    libraries: [],
    loading: true,
  };
  private readonly changeEmitter = new Emitter<void>();
  readonly onDidChange = this.changeEmitter.event;

  constructor(
    private readonly store: WebLibraryConfigurationStore,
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

  get state(): Readonly<MobileSetupState> {
    return this.status;
  }

  readonly refresh = async (): Promise<void> => {
    this.status.error = undefined;
    this.status.loading = true;
    this.changeEmitter.fire();
    try {
      this.status.libraries = await this.store.list();
    } catch (cause) {
      this.status.error = errorMessage(cause);
    }
    this.status.loading = false;
    this.changeEmitter.fire();
  };

  readonly prepare = (storage: S3StorageConnection): Promise<string> => this.store.prepare(storage);

  readonly create = async (request: MobileCreateLibraryInput): Promise<void> => {
    await this.store.create(request);
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'create',
      storage: 's3',
    });
    this.finish();
  };

  readonly restore = async (request: MobileRestoreLibraryInput): Promise<void> => {
    await this.store.restore(request);
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'restore',
      storage: 's3',
      method: request.viaPair ? 'pair' : request.viaQr ? 'qr' : 'manual',
    });
    this.finish();
  };

  readonly authorizeGoogleDrive = (signal?: AbortSignal): Promise<GoogleDriveTokens> =>
    authorizeGoogleDrive({ signal });

  readonly createGoogleDrive = async (request: MobileGoogleDriveLibraryInput): Promise<void> => {
    await this.store.createGoogleDrive(request);
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'create',
      storage: 'google-drive',
      method: 'oauth',
    });
    this.finish();
  };

  readonly listGoogleDriveLibraries = (tokens: GoogleDriveTokens) =>
    this.store.listGoogleDriveLibraries(tokens);

  readonly restoreGoogleDrive = async (
    request: MobileRestoreGoogleDriveLibraryInput,
  ): Promise<void> => {
    await this.store.restoreGoogleDrive(request);
    this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
      action: 'restore',
      storage: 'google-drive',
      method: 'oauth',
    });
    this.finish();
  };
}
