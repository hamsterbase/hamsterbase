import { localize } from '@/base/locales/nls';
import { encodeLibraryConnectionQr } from '@/core/libraryConnectionQr';
import { mountLibraryWorkbench } from '@/library/mountLibraryWorkbench';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { ExperienceStorageSettings } from '@/library/view/shared/components/ExperienceStorageSettings/ExperienceStorageSettings';
import { S3StorageSettings } from '@/library/view/shared/components/S3StorageSettings/S3StorageSettings';
import { WebpageSyncButton } from '@/library/view/shared/components/WebpageSyncButton/WebpageSyncButton';
import { ExtensionClipContribution } from '../services/ExtensionClipContribution';
import type { WebLibraryTarget } from '../services/BrowserLaunchService';
import { registerWebLibraryServices } from './registerWebLibraryServices';

export function mountWebLibraryApp(
  element: HTMLElement,
  target: WebLibraryTarget,
  navigation: LibraryNavigationService,
  extension = false,
): Promise<void> {
  const library =
    target.mode === 'normal' && target.library.storage.kind === 's3' ? target.library : undefined;
  return mountLibraryWorkbench(element, {
    services: registerWebLibraryServices(target, navigation, extension),
    hashRouter: extension,
    registerExtraContributions: extension
      ? (registry) => {
          registry.register('blockStartup', ExtensionClipContribution);
        }
      : undefined,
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
