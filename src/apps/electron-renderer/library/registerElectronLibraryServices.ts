import { ElectronClipboardService } from '../services/clipboard/ElectronClipboardService';
import { ElectronAppUpdateService } from '../services/app-update/ElectronAppUpdateService';
import { ElectronInboxServerService } from '../services/inbox-server/ElectronInboxServerService';
import { IInboxServerService } from '../services/inbox-server/inboxServerService';
import { IAppUpdateService } from '@/platform/app-update/common/appUpdateService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  webpageSaveCountBucket,
} from '@/platform/analytics/common/analyticsEvents';
import { ElectronRecentFolderActions } from '../services/folder-selection/ElectronRecentFolderActions';
import { ServiceCollection } from '@hamsterbase/foundation/instantiation';
import type { FolderWindowTarget } from '@/core/folderLibrary';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import { registerLibraryServices } from '@/library/registerLibraryServices';
import { ElectronFolderSelectionService } from '../services/folder-selection/ElectronFolderSelectionService';
import {
  IFolderSelectionService,
  IRecentFolderActions,
} from '../services/folder-selection/folderSelectionService';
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
  const synapse = new ElectronRendererSynapseService(bridge, info.scope);
  const services = new ServiceCollection();
  const selection = new ElectronFolderSelectionService(bridge);
  const storage = new ElectronFolderStorageService(bridge, info);
  services.set(IFolderSelectionService, selection);
  services.set(IRecentFolderActions, new ElectronRecentFolderActions(bridge, windows));
  services.set(IFolderStorageService, storage);
  services.set(IFolderWindowService, windows);
  services.set(IInboxServerService, await ElectronInboxServerService.create(bridge));
  if (bridge.runtime.os === 'macos')
    services.set(IAppUpdateService, await ElectronAppUpdateService.create(bridge));
  await Promise.all([selection.refresh(), storage.refresh()]);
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
  return {
    services: instantiation,
    storage,
  };
}
