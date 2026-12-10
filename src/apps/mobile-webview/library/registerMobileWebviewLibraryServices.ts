import { startSharedImports } from './startSharedImports';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { ReaderViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { IViewsService } from '@/library/workbench/views/viewsService';
import { registerMobileLibraryServices } from '@/mobile/registerMobileLibraryServices';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import {
  IMobileAppUpdateService,
  type MobileAppUpdateService,
} from '@/platform/app-update/common/mobileAppUpdateService';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { BrowserWebImportHost } from '@/platform/web-import/browser/BrowserWebImportHost';
import { IFileDownloadService } from '@/platform/file-download/common/fileDownloadService';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { ITranslationService } from '@/services/translation/common/translationService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { ICommandService } from '@hamsterbase/foundation/commands';
import type {
  PrivateLibraryRegistry,
  PrivateLibraryEntry,
} from '../services/privateLibraryRegistry';
import { MobileWebviewNavigation } from '../services/MobileWebviewNavigation';
import { MobileWebviewSynapseService } from '../services/MobileWebviewSynapseService';
import {
  ServiceCollection,
  type IInstantiationService,
} from '@hamsterbase/foundation/instantiation';

export async function registerMobileWebviewLibraryServices(
  host: MobileHost,
  registry: PrivateLibraryRegistry,
  entry: PrivateLibraryEntry,
  appUpdate: MobileAppUpdateService,
) {
  let waitForImports: (() => Promise<void>) | undefined;
  const flush = async () => {
    await waitForImports?.();
    await services.invokeFunction((accessor) => {
      if (host.isIPad) accessor.get(IViewsService).getView(ReaderViewId)?.flushReadingProgress();
      else accessor.get(IMobileReaderService).flushReadingProgress();
      return Promise.all([
        accessor.get(IWebpageService).whenLocalWritesFinish(),
        accessor.get(ISmartViewService).whenLocalWritesFinish(),
        accessor.get(ITranslationService).whenLocalWritesFinish(),
        synapse.flushPreferences(),
      ]);
    });
  };
  const navigation: MobileWebviewNavigation = new MobileWebviewNavigation(
    registry,
    flush,
    () => synapse.close(),
    () => synapse.pauseAndAbortCloud(),
  );
  const synapse: MobileWebviewSynapseService = new MobileWebviewSynapseService(
    host,
    entry,
    () =>
      navigation.change(async () => {
        await synapse.confirmDeletion();
        await registry.markForDeletion(entry.libraryId);
      }),
    async (nextName) => {
      await registry.rename(entry.libraryId, nextName);
    },
  );
  const launch = {
    mode: 'normal',
    library: {
      libraryId: entry.libraryId,
      libraryScope: entry.scope,
      name: entry.name,
      createdAt: entry.createdAt,
      storage: {
        kind: 'folder',
        displayName: localize(
          entry.syncProvider === 'google-drive'
            ? 'mobile.localAndGoogleDrive'
            : entry.synced
              ? 'mobile.localAndS3'
              : 'mobile.localOnly',
        ),
      },
    },
  } as const;
  const webImport = new BrowserWebImportHost(host.webImport);
  const clipboard = { _serviceBrand: undefined, writeText: (text: string) => webImport.copy(text) };
  const hostServices = new ServiceCollection();
  hostServices.set(IWebImportHost, webImport);
  if (host.saveFile) hostServices.set(IFileDownloadService, { save: host.saveFile });
  const services: IInstantiationService = host.isIPad
    ? (await import('@/library/registerLibraryServices')).registerLibraryServices(
        launch,
        synapse,
        navigation,
        clipboard,
        hostServices,
      )
    : registerMobileLibraryServices(launch, synapse, navigation, clipboard, (collection) => {
        collection.set(IWebImportHost, webImport);
        collection.set(IMobileAppUpdateService, appUpdate);
        collection.set(IMobileHostService, {
          storage: synapse,
          version: host.version,
          onActiveChange: host.onActiveChange,
          openExternal: (url) => void host.openExternal(url).catch(reportError),
          setSurfaceTheme: host.setSurfaceTheme,
          volumeKey: host.volumeKey,
        });
      });
  function reportError(error: unknown) {
    const toast = { message: errorMessage(error), variant: 'error' } as const;
    services.invokeFunction((accessor) => {
      if (host.isIPad)
        void accessor.get(ICommandService).executeCommand(SHOW_TOAST_COMMAND_ID, toast);
      else accessor.get(IMobileToastService).show(toast);
    });
  }
  host.onActiveChange((active) => {
    if (!active && synapse.getSession()) void flush().catch(reportError);
  });
  return {
    services,
    storage: synapse,
    startImports: () => {
      waitForImports = startSharedImports(services, host, () => !navigation.isChanging);
    },
  };
}
