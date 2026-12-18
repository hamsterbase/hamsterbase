import { localize } from '@/base/locales/nls';
import { mountLibraryWorkbench } from '@/library/mountLibraryWorkbench';
import { DESKTOP_EBOOKS_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { INavigationService } from '@hamsterbase/workbench';
import type { MobileLibraryStorage } from '@/mobile/services/host/mobileHostService';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { IPadStorageSettings } from './view/IPadStorageSettings/IPadStorageSettings';
import { IPadSyncButton } from './view/IPadSyncButton/IPadSyncButton';
import './styles/ipadWorkbench.css';

export async function mountIPadLibraryApp(
  element: HTMLElement,
  services: IInstantiationService,
  storage: MobileLibraryStorage,
  host: MobileHost,
) {
  await mountLibraryWorkbench(element, {
    services,
    view: {
      compactSidebar: true,
      syncButton: <IPadSyncButton storage={storage} />,
      storageSettings: <IPadStorageSettings storage={storage} />,
      cacheDescription: localize('folder.cache'),
    },
    hostHandlesForeground: true,
  });
  element.classList.add('hb-ipad-workbench');
  const navigation = services.invokeFunction((accessor) => accessor.get(INavigationService));
  const syncStatusBar = () =>
    host.setSurfaceTheme?.(
      undefined,
      navigation.location.pathname.startsWith(DESKTOP_EBOOKS_PATH + '/'),
    );
  navigation.onDidChangeLocation(syncStatusBar);
  syncStatusBar();
}
