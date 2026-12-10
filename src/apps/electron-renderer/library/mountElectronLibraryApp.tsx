import { localize } from '@/base/locales/nls';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { FolderWindowTarget } from '@/core/folderLibrary';
import { mountLibraryWorkbench } from '@/library/mountLibraryWorkbench';
import type { ElectronLibraryWindowService } from '../services/window/ElectronLibraryWindowService';
import { registerElectronLibraryServices } from './registerElectronLibraryServices';
import { registerFolderMenu } from './registerFolderMenu';
import { DesktopAppSettings } from './view/modules/DesktopAppSettings/DesktopAppSettings';
import { FolderStorageSettings } from './view/modules/FolderStorageSettings/FolderStorageSettings';
import { FolderSyncButton } from './view/modules/FolderSyncButton/FolderSyncButton';
import { InboxServerSettings } from './view/modules/InboxServerSettings/InboxServerSettings';
import { SidebarAppUpdate } from './view/modules/SidebarAppUpdate/SidebarAppUpdate';

export async function mountElectronLibraryApp(
  element: HTMLElement,
  bridge: ElectronBridge,
  windows: ElectronLibraryWindowService,
  target: Extract<FolderWindowTarget, { kind: 'library' }>,
): Promise<void> {
  const { services, storage } = await registerElectronLibraryServices(bridge, windows, target);
  return mountLibraryWorkbench(element, {
    services,
    view: {
      sidebarFooter: bridge.runtime.os === 'macos' && <SidebarAppUpdate />,
      syncButton: <FolderSyncButton />,
      storageSettings: <FolderStorageSettings />,
      desktopSettings: <DesktopAppSettings isMacos={bridge.runtime.os === 'macos'} />,
      inboxServerSettings: <InboxServerSettings />,
      hasLegacyFolderImport: true,
      cacheDescription: localize('folder.cache'),
    },
    registerMenu: registerFolderMenu,
    externalSync: storage,
  });
}
