import { localize } from '@/base/locales/nls';
import { encodeLibraryConnectionQr } from '@/core/libraryConnectionQr';
import { mountLibraryWorkbench } from '@/library/mountLibraryWorkbench';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { ExperienceStorageSettings } from '@/library/view/shared/components/ExperienceStorageSettings/ExperienceStorageSettings';
import { GoogleDriveStorageSettings } from '@/library/view/shared/components/GoogleDriveStorageSettings/GoogleDriveStorageSettings';
import { S3StorageSettings } from '@/library/view/shared/components/S3StorageSettings/S3StorageSettings';
import { WebpageSyncButton } from '@/library/view/shared/components/WebpageSyncButton/WebpageSyncButton';
import { authorizeGoogleDrive } from '@/services/synapse/common/googleDriveOAuth';
import { ExtensionClipContribution } from '../services/ExtensionClipContribution';
import { LibraryInitialization } from '../services/LibraryInitialization';
import type { WebLibraryTarget } from '../services/BrowserLaunchService';
import { registerWebLibraryServices } from './registerWebLibraryServices';

export function mountWebLibraryApp(
  element: HTMLElement,
  target: WebLibraryTarget,
  navigation: LibraryNavigationService,
  extension = false,
): Promise<void> {
  const configuredLibrary = target.mode === 'normal' ? target.library : undefined;
  const s3Storage =
    configuredLibrary?.storage.kind === 's3' ? configuredLibrary.storage : undefined;
  const googleDriveStorage =
    configuredLibrary?.storage.kind === 'google-drive' ? configuredLibrary.storage : undefined;
  const store = new LibraryInitialization();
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
      storageSettings:
        configuredLibrary && s3Storage ? (
          <S3StorageSettings
            config={s3Storage.config}
            connection={async () => ({
              name:
                configuredLibrary.name?.trim() ||
                s3Storage.displayName ||
                localize('library.title'),
              config: s3Storage.config,
              recoveryPhrase: configuredLibrary.recoveryPhrase,
            })}
            connectionQr={async () =>
              encodeLibraryConnectionQr({
                name:
                  configuredLibrary.name?.trim() ||
                  s3Storage.displayName ||
                  localize('library.title'),
                config: s3Storage.config,
                recoveryPhrase: configuredLibrary.recoveryPhrase,
              })
            }
          />
        ) : configuredLibrary && googleDriveStorage ? (
          <GoogleDriveStorageSettings
            config={googleDriveStorage.config}
            initialName={configuredLibrary.name?.trim() || localize('library.title')}
            onRename={async (nextName) => {
              await store.rename(configuredLibrary.libraryId, nextName);
            }}
            onReauthorize={async () => {
              const tokens = await authorizeGoogleDrive({ openMode: 'popup' });
              await store.reauthorizeGoogleDrive(configuredLibrary.libraryId, tokens);
              return tokens.email;
            }}
          />
        ) : (
          <ExperienceStorageSettings />
        ),
      cacheDescription: configuredLibrary
        ? localize('settings.libraryLocalCacheDescription')
        : undefined,
    },
  });
}
