import { Emitter } from '@hamsterbase/foundation/event';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { formatBytes } from '@/base/utils/formatBytes';
import type { S3StorageConnection } from '@/core/storageConnection';
import type {
  MobileCreateLibraryInput,
  MobileGoogleDriveLibraryInput,
  MobileLegacyExportState,
  MobileRestoreGoogleDriveLibraryInput,
  MobileRestoreLibraryInput,
  MobileSetupService,
} from '@/mobile/services/setup/mobileSetupService';
import type { MobileToastService } from '@/mobile/services/toast/mobileToastService';
import type { AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import type { GoogleDriveTokens } from '@/core/googleDrive';
import { authorizeGoogleDrive } from '@/services/synapse/common/googleDriveOAuth';
import {
  listGoogleDriveFolderLibraries,
  prepareS3Folder,
} from '@/services/synapse/common/folderLibraryConfig';
import { mobileS3Transport } from '@/services/synapse/common/mobileS3Transport';
import type { PrivateLibraryRegistry } from './privateLibraryRegistry';
import type { ChangeLibrary } from './privateLibraryRegistry';

export class MobileWebviewSetupService implements MobileSetupService {
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  readonly canScanQr = true;
  private legacyExport: MobileLegacyExportState = { status: 'idle' };
  private hasExportedLegacyData = false;
  private activeExport?: Promise<void>;
  private backInterceptor?: () => boolean;
  constructor(
    private readonly host: MobileHost,
    private readonly registry: PrivateLibraryRegistry,
    private readonly change: ChangeLibrary,
    private hasLegacyData: boolean,
    private readonly toast: MobileToastService,
    private readonly analytics: AnalyticsService,
    private readonly error?: string,
  ) {}
  get state() {
    return {
      loading: false,
      error: this.error,
      hasLegacyData: this.hasLegacyData,
      hasExportedLegacyData: this.hasExportedLegacyData,
      legacyExport: this.legacyExport,
      libraries: this.registry.libraries.map((entry) => ({
        libraryId: entry.libraryId,
        name: entry.name,
        storage: {
          kind: 'folder' as const,
          displayName: localize(
            entry.syncProvider === 'google-drive'
              ? 'mobile.localAndGoogleDrive'
              : entry.synced
                ? 'mobile.localAndS3'
                : 'mobile.localOnly',
          ),
        },
      })),
    };
  }
  async refresh() {}
  private setExportState(state: MobileLegacyExportState) {
    this.legacyExport = state;
    this.changed.fire();
  }
  async exportLegacyData() {
    const legacy = this.host.legacyData;
    if (!legacy || !this.hasLegacyData) return;
    const { status } = this.legacyExport;
    if (
      status === 'choosing' ||
      status === 'preparing' ||
      status === 'exporting' ||
      status === 'deleting'
    )
      return;
    this.setExportState({ status: 'choosing' });
    const run = this.runLegacyExport(legacy);
    this.activeExport = run;
    await run;
  }
  private async runLegacyExport(legacy: NonNullable<MobileHost['legacyData']>) {
    try {
      const result = await legacy.exportArchive(({ phase, ...counts }) => {
        this.setExportState(
          phase === 'preparing' ? { status: phase } : { status: phase, ...counts },
        );
      });
      if (result.status === 'completed') {
        this.hasExportedLegacyData = true;
        this.setExportState({ status: 'idle' });
        this.toast.show({
          variant: 'success',
          message: localize('mobile.legacyDataExported', {
            size: formatBytes(result.bytes, getCurrentLocale()),
          }),
        });
      } else {
        this.setExportState({ status: 'idle' });
      }
    } catch (error) {
      console.warn('导出旧版数据失败', error);
      this.setExportState({
        status: 'error',
        message: localize('mobile.legacyDataExportFailed'),
      });
    } finally {
      this.activeExport = undefined;
    }
  }
  async cancelLegacyDataExport() {
    const pending = this.activeExport;
    await this.host.legacyData?.cancelExport();
    await pending;
  }
  async deleteLegacyData() {
    const legacy = this.host.legacyData;
    if (!legacy || !this.hasLegacyData) return false;
    const { status } = this.legacyExport;
    if (
      status === 'choosing' ||
      status === 'preparing' ||
      status === 'exporting' ||
      status === 'deleting'
    )
      return false;
    this.setExportState({ status: 'deleting' });
    try {
      await legacy.deleteData();
      this.hasLegacyData = false;
      this.hasExportedLegacyData = false;
      this.setExportState({ status: 'idle' });
      return true;
    } catch (error) {
      console.warn('删除旧版数据失败', error);
      this.setExportState({ status: 'error', message: localize('mobile.legacyDataDeleteFailed') });
      return false;
    }
  }
  registerBackInterceptor(handler: () => boolean) {
    this.backInterceptor = handler;
    return () => {
      if (this.backInterceptor === handler) this.backInterceptor = undefined;
    };
  }
  handleBack() {
    return this.backInterceptor?.() ?? false;
  }
  prepare(storage: S3StorageConnection) {
    return prepareS3Folder(storage.config, mobileS3Transport(this.host));
  }
  createLocal(name: string) {
    return this.change(async () => {
      await this.registry.create({ name }, mobileS3Transport(this.host));
      this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
        action: 'create',
        storage: 'folder',
      });
    });
  }
  create(input: MobileCreateLibraryInput) {
    return this.change(async () => {
      await this.registry.create(
        {
          name: input.name ?? '',
          connection: input.storage.config,
          backedUpRecoveryPhrase: input.recoveryPhrase,
        },
        mobileS3Transport(this.host),
      );
      this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
        action: 'create',
        storage: 's3',
      });
    });
  }
  restore(input: MobileRestoreLibraryInput) {
    return this.change(async () => {
      await this.registry.create(
        {
          name: input.name ?? '',
          connection: input.storage.config,
          recoveryPhrase: input.recoveryPhrase,
        },
        mobileS3Transport(this.host),
      );
      this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
        action: 'restore',
        storage: 's3',
        method: input.viaPair ? 'pair' : input.viaQr ? 'qr' : 'manual',
      });
    });
  }
  authorizeGoogleDrive(signal?: AbortSignal) {
    const transport = mobileS3Transport(this.host);
    return authorizeGoogleDrive({
      fetch: transport.fetch,
      openExternal: (url) => this.host.openExternal(url),
      signal,
    });
  }
  listGoogleDriveLibraries(tokens: GoogleDriveTokens) {
    const existingScopes = new Set(this.registry.libraries.map((item) => item.scope));
    return listGoogleDriveFolderLibraries(tokens, existingScopes, mobileS3Transport(this.host));
  }
  createGoogleDrive(input: MobileGoogleDriveLibraryInput) {
    return this.change(async () => {
      await this.registry.create(
        {
          name: input.name,
          googleDrive: {
            rootId: input.rootId,
            tokens: input.tokens,
          },
          googleDriveRestore: false,
        },
        mobileS3Transport(this.host),
      );
      this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
        action: 'create',
        storage: 'google-drive',
        method: 'oauth',
      });
    });
  }
  restoreGoogleDrive(input: MobileRestoreGoogleDriveLibraryInput) {
    return this.change(async () => {
      await this.registry.create(
        {
          name: input.name,
          googleDrive: {
            rootId: input.rootId,
            tokens: input.tokens,
          },
          googleDriveRestore: true,
        },
        mobileS3Transport(this.host),
      );
      this.analytics.track(ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE, {
        action: 'restore',
        storage: 'google-drive',
        method: 'oauth',
      });
    });
  }
}
