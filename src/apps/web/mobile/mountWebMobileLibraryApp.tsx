import { localize } from '@/base/locales/nls';
import { encodeLibraryConnectionQr } from '@hamsterbase/pairing';
import { BrowserClipboardService } from '@/platform/clipboard/browser/BrowserClipboardService';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { MemorySynapseService } from '@/services/synapse/common/MemorySynapseService';
import { mountMobileLibraryApp } from '@/mobile/mountMobileLibraryApp';
import { registerMobileLibraryServices } from '@/mobile/registerMobileLibraryServices';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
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
    target.mode === 'normal' ? new BrowserSynapseService(true) : new MemorySynapseService(true);
  const s3Library =
    target.mode === 'normal' && target.library.storage.kind === 's3'
      ? { library: target.library, storage: target.library.storage }
      : undefined;
  const loadConnection = s3Library
    ? async () => ({
        name:
          s3Library.library.name?.trim() ||
          s3Library.storage.displayName ||
          localize('library.title'),
        config: s3Library.storage.config,
        recoveryPhrase: s3Library.library.recoveryPhrase,
      })
    : undefined;
  const services = registerMobileLibraryServices(
    launch,
    synapse,
    navigation,
    new BrowserClipboardService(),
    loadConnection
      ? (collection) => {
          collection.set(IMobileHostService, {
            openExternal: (url) => {
              window.open(url, '_blank', 'noopener,noreferrer');
            },
            connectionExport: {
              load: loadConnection,
              qr: async () => encodeLibraryConnectionQr(await loadConnection()),
            },
          });
        }
      : undefined,
  );
  return mountMobileLibraryApp(element, services);
}
