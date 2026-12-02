import { BrowserClipboardService } from '@/platform/clipboard/browser/BrowserClipboardService';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { MemorySynapseService } from '@/services/synapse/common/MemorySynapseService';
import { mountMobileLibraryApp } from '@/mobile/mountMobileLibraryApp';
import { registerMobileLibraryServices } from '@/mobile/registerMobileLibraryServices';
import type { MobileLaunch } from '@/mobile/services/launch/mobileLaunch';
import type { WebLibraryTarget } from '../services/BrowserLaunchService';
import { BrowserSynapseService } from '../services/BrowserSynapseService';

export function mountWebMobileLibraryApp(
  element: HTMLElement,
  target: WebLibraryTarget,
  navigation: LibraryNavigationService,
): Promise<void> {
  const launch: MobileLaunch =
    target.mode === 'normal' ? { mode: 'normal', library: target.library } : { mode: 'experience' };
  const synapse =
    target.mode === 'normal' ? new BrowserSynapseService() : new MemorySynapseService();
  const services = registerMobileLibraryServices(
    launch,
    synapse,
    navigation,
    new BrowserClipboardService(),
  );
  return mountMobileLibraryApp(element, services);
}
