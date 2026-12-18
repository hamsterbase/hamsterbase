import { ServiceCollection } from '@hamsterbase/foundation/instantiation';
import { registerLibraryServices } from '@/library/registerLibraryServices';
import { BrowserClipboardService } from '@/platform/clipboard/browser/BrowserClipboardService';
import { ChromeExtensionHostService } from '@/platform/chrome-extension/browser/ChromeExtensionHost';
import { IExtensionHostService } from '@/platform/chrome-extension/common/extensionHost';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { MemorySynapseService } from '@/services/synapse/common/MemorySynapseService';
import type { WebLibraryTarget } from '../services/BrowserLaunchService';
import { BrowserSynapseService } from '../services/BrowserSynapseService';

export function registerWebLibraryServices(
  target: WebLibraryTarget,
  navigation: LibraryNavigationService,
  extension: boolean,
) {
  const synapse =
    target.mode === 'normal' ? new BrowserSynapseService(true) : new MemorySynapseService(true);
  const services = new ServiceCollection();
  if (extension) {
    services.set(IExtensionHostService, new ChromeExtensionHostService());
  }
  return registerLibraryServices(
    target,
    synapse,
    navigation,
    new BrowserClipboardService(),
    services,
  );
}
