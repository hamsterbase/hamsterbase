import { ICommandService } from '@hamsterbase/foundation/commands';
import { IconButton, SettingsGroup, type SettingsItem } from '@hamsterbase/ui';
import { Copy } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@/base/utils/error';
import type { LibraryConnection, LibraryConnectionQr } from '@/core/libraryConnectionQr';
import type { S3ConnectionConfig } from '@/core/storageConnection';
import { parseHttpUrl } from '@/core/webpageUrl';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { LibraryConnectionQrButton } from './components/LibraryConnectionQrButton/LibraryConnectionQrButton';
import { s3SettingsStyles as styles } from './styles/s3SettingsStyles';

export type S3StorageDisplay = Pick<
  S3ConnectionConfig,
  'endpoint' | 'region' | 'bucket' | 'prefix'
>;

/** Web 与桌面端共用的 S3 兼容对象存储只读配置分组；桌面端可追加同步选项。 */
export function S3StorageSettings({
  config,
  connectionQr,
  connection,
  showStorageType = true,
  extraItems = [],
}: {
  readonly config: S3StorageDisplay;
  readonly connectionQr: () => Promise<LibraryConnectionQr>;
  readonly connection?: () => Promise<LibraryConnection>;
  readonly showStorageType?: boolean;
  readonly extraItems?: readonly SettingsItem[];
}) {
  const clipboard = useService(IClipboardService);
  const commands = useService(ICommandService);
  const parsedEndpoint = parseHttpUrl(config.endpoint);
  const endpointUrl = parsedEndpoint ? new URL(parsedEndpoint) : undefined;
  const endpoint = endpointUrl
    ? endpointUrl.origin + (endpointUrl.pathname === '/' ? '' : endpointUrl.pathname)
    : undefined;
  const copyEndpoint = async (value: string) => {
    try {
      await clipboard.writeText(value);
      await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('settings.libraryEndpointCopied'),
        variant: 'success',
      });
    } catch (cause) {
      await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: errorMessage(cause),
        variant: 'error',
      });
    }
  };

  const storageItems: SettingsItem[] = [
    ...(showStorageType
      ? [
          {
            id: 'storage-type',
            type: 'label' as const,
            title: localize('settings.libraryStorageType'),
            variant: 'strong' as const,
            value: localize('onboarding.s3Title'),
          },
        ]
      : []),
    {
      id: 'endpoint',
      type: 'custom',
      title: localize('settings.libraryEndpoint'),
      control: endpoint ? (
        <div className={styles.Endpoint}>
          <span className={styles.Value}>{endpoint}</span>
          <IconButton
            size="sm"
            variant="ghost"
            aria-label={localize('settings.libraryEndpointCopy')}
            title={localize('settings.libraryEndpointCopy')}
            onClick={() => void copyEndpoint(endpoint)}
          >
            <Copy size={14} strokeWidth={1.5} />
          </IconButton>
        </div>
      ) : (
        localize('settings.libraryEndpointUnavailable')
      ),
    },
    {
      id: 'region',
      type: 'label',
      title: localize('settings.libraryRegion'),
      value: config.region,
    },
    {
      id: 'bucket',
      type: 'label',
      title: localize('settings.libraryBucket'),
      value: config.bucket,
    },
    {
      id: 'prefix',
      type: 'label',
      title: localize('settings.libraryPrefix'),
      value: config.prefix || localize('settings.libraryPrefixEmpty'),
    },
    {
      id: 'connection-qr',
      type: 'custom',
      title: localize('libraryConnectionQr.connectMobile'),
      description: localize('libraryConnectionQr.connectMobileDescription'),
      control: <LibraryConnectionQrButton load={connectionQr} loadConnection={connection} />,
    },
    ...extraItems,
  ];
  return <SettingsGroup title={localize('settings.libraryStorage')} items={storageItems} />;
}
