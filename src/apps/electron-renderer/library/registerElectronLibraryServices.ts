import { ElectronClipboardService } from '../services/clipboard/ElectronClipboardService';
import { ElectronAppUpdateService } from '../services/app-update/ElectronAppUpdateService';
import { ElectronDesktopPreferencesService } from '../services/desktop-preferences/ElectronDesktopPreferencesService';
import { IDesktopPreferencesService } from '../services/desktop-preferences/desktopPreferencesService';
import { ElectronInboxServerService } from '../services/inbox-server/ElectronInboxServerService';
import { IInboxServerService } from '../services/inbox-server/inboxServerService';
import { ElectronLegacyFolderImportService } from '../services/legacy-folder-import/ElectronLegacyFolderImportService';
import { ILegacyFolderImportService } from '@/platform/legacy-folder-import/common/legacyFolderImportService';
import { IAppUpdateService } from '@/platform/app-update/common/appUpdateService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  webpageSaveCountBucket,
} from '@/platform/analytics/common/analyticsEvents';
import { ElectronRecentFolderActions } from '../services/folder-selection/ElectronRecentFolderActions';
import { ServiceCollection } from '@hamsterbase/foundation/instantiation';
import { SyncLifecycle } from '@hamsterbase/domain';
import type { FolderWindowTarget } from '@hamsterbase/library';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import { registerLibraryServices } from '@/library/registerLibraryServices';
import { IRecentFolderActions } from '../services/folder-selection/folderSelectionService';
import type { ElectronLibraryWindowService } from '../services/window/ElectronLibraryWindowService';
import { IFolderWindowService } from '../services/window/folderWindowService';
import { ElectronFolderStorageService } from './services/folder-storage/ElectronFolderStorageService';
import { IFolderStorageService } from './services/folder-storage/folderStorageService';
import { ElectronRendererSynapseService } from './services/ElectronRendererSynapseService';

export async function registerElectronLibraryServices(
  bridge: ElectronBridge,
  windows: ElectronLibraryWindowService,
  target: Extract<FolderWindowTarget, { kind: 'library' }>,
) {
  const info = target.library;
  const clipboard = new ElectronClipboardService(bridge);
  const services = new ServiceCollection();
  const lifecycle = new SyncLifecycle({
    sync: () => bridge.folders.sync(),
    setPaused: (paused, syncOnResume) => bridge.folders.setSyncPaused(paused, syncOnResume),
  });
  const storage = new ElectronFolderStorageService(bridge, info, lifecycle);
  const synapse = new ElectronRendererSynapseService(bridge, storage, lifecycle);
  services.set(IRecentFolderActions, new ElectronRecentFolderActions(bridge, windows));
  services.set(IFolderStorageService, storage);
  services.set(IFolderWindowService, windows);
  services.set(IInboxServerService, await ElectronInboxServerService.create(bridge));
  services.set(ILegacyFolderImportService, new ElectronLegacyFolderImportService(bridge));
  services.set(IDesktopPreferencesService, await ElectronDesktopPreferencesService.create(bridge));
  if (bridge.runtime.os === 'macos')
    services.set(IAppUpdateService, await ElectronAppUpdateService.create(bridge));
  await storage.refresh();
  const launch = {
    mode: 'normal',
    library: {
      libraryId: 'library-' + info.scope,
      libraryScope: info.scope,
      name: info.name,
      createdAt: info.createdAt,
      storage: { kind: 'folder', displayName: info.folder },
    },
  } as const;
  const instantiation = registerLibraryServices(launch, synapse, windows, clipboard, services);
  const disposeBeforeQuit = bridge.window.onBeforeQuit(() => synapse.lifecycle.flush());
  window.addEventListener('pagehide', disposeBeforeQuit, { once: true });
  const analytics = instantiation.invokeFunction((accessor) => accessor.get(IAnalyticsService));
  const disposeSavedListener = bridge.onWebpageSaved?.(({ source, format, count }) => {
    analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
      source,
      format,
      count_bucket: webpageSaveCountBucket(count),
    });
  });
  if (disposeSavedListener) {
    window.addEventListener('pagehide', disposeSavedListener, { once: true });
  }
  return instantiation;
}
