import { BrowserClipboardService } from '@/platform/clipboard/browser/BrowserClipboardService';
import { localize } from '@/base/locales/nls';
import { encodeLibraryConnectionQr } from '@/core/libraryConnectionQr';
import { mountLibraryWorkbench } from '@/library/mountLibraryWorkbench';
import { registerLibraryServices } from '@/library/registerLibraryServices';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { ExperienceStorageSettings } from '@/library/view/shared/components/ExperienceStorageSettings/ExperienceStorageSettings';
import { S3StorageSettings } from '@/library/view/shared/components/S3StorageSettings/S3StorageSettings';
import { WebpageSyncButton } from '@/library/view/shared/components/WebpageSyncButton/WebpageSyncButton';
import { MemorySynapseService } from '@/services/synapse/common/MemorySynapseService';
import { BrowserSynapseService } from '../services/BrowserSynapseService';
import type { WebLibraryTarget } from '../services/BrowserLaunchService';

export function mountWebLibraryApp(
  element: HTMLElement,
  target: WebLibraryTarget,
  navigation: LibraryNavigationService,
): Promise<void> {
  const library =
    target.mode === 'normal' && target.library.storage.kind === 's3' ? target.library : undefined;
  const synapse =
    target.mode === 'normal' ? new BrowserSynapseService() : new MemorySynapseService();
  return mountLibraryWorkbench(element, {
    services: registerLibraryServices(target, synapse, navigation, new BrowserClipboardService()),
    view: {
      syncButton: <WebpageSyncButton />,
      storageSettings: library ? (
        <S3StorageSettings
          config={library.storage.config}
          connectionQr={async () =>
            encodeLibraryConnectionQr({
              name:
                library.name?.trim() || library.storage.displayName || localize('library.title'),
              config: library.storage.config,
              recoveryPhrase: library.recoveryPhrase,
            })
          }
        />
      ) : (
        <ExperienceStorageSettings />
      ),
      cacheDescription: library ? localize('settings.libraryLocalCacheDescription') : undefined,
    },
  });
}
