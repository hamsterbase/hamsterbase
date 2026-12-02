import { localize } from '@/base/locales/nls';
import { mountLibraryWorkbench } from '@/library/mountLibraryWorkbench';
import type { MobileLibraryStorage } from '@/mobile/services/host/mobileHostService';
import type { Event } from '@hamsterbase/foundation/event';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { IPadStorageSettings } from './view/IPadStorageSettings/IPadStorageSettings';
import { IPadSyncButton } from './view/IPadSyncButton/IPadSyncButton';
import './styles/ipadWorkbench.css';

export async function mountIPadLibraryApp(
  element: HTMLElement,
  services: IInstantiationService,
  storage: MobileLibraryStorage,
  onActiveChange: Event<boolean>,
) {
  await mountLibraryWorkbench(element, {
    services,
    view: {
      compactSidebar: true,
      syncButton: <IPadSyncButton storage={storage} />,
      storageSettings: <IPadStorageSettings storage={storage} />,
      cacheDescription: localize('folder.cache'),
    },
    externalSync: {
      onActiveChange,
      onDocumentsChanged: storage.onDocumentsChanged,
      sync: () => storage.sync(),
    },
  });
  element.classList.add('hb-ipad-workbench');
}
