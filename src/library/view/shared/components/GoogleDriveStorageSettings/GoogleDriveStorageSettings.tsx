import { ICommandService } from '@hamsterbase/foundation/commands';
import { Button, Input, SettingsGroup, type SettingsItem } from '@hamsterbase/ui';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@/base/utils/error';
import { GoogleOAuthCancelledError } from '@/core/googleDrive';
import { shortGoogleDriveRootId } from '@/core/googleDriveFormSchema';
import type { GoogleDriveConnectionConfig } from '@/core/storageConnection';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { ILibraryService } from '@/services/library/common/libraryService';

/** Web 与桌面端共用的 Google Drive 存储信息、本地名称修改与重新授权分组。 */
export function GoogleDriveStorageSettings({
  config,
  initialName,
  onRename,
  onReauthorize,
  showStorageType = true,
  extraItems = [],
}: {
  readonly config: GoogleDriveConnectionConfig;
  readonly initialName: string;
  readonly onRename: (name: string) => Promise<void>;
  readonly onReauthorize: () => Promise<string | undefined>;
  readonly showStorageType?: boolean;
  readonly extraItems?: readonly SettingsItem[];
}) {
  const commands = useService(ICommandService);
  const libraryService = useService(ILibraryService);
  const [updatedEmail, setUpdatedEmail] = useState<string>();
  const [savedBaseName, setSavedBaseName] = useState<string>();
  const [editedName, setEditedName] = useState<string>();
  const [savingName, setSavingName] = useState(false);
  const [reauthorizing, setReauthorizing] = useState(false);

  const effectiveBaseName = savedBaseName ?? initialName;
  const nameDraft = editedName ?? effectiveBaseName;
  const displayEmail = updatedEmail ?? config.email;
  const trimmedName = nameDraft.trim();
  const canSaveName = Boolean(
    trimmedName && trimmedName !== effectiveBaseName.trim() && !savingName,
  );

  const saveLocalName = async () => {
    if (!canSaveName) return;
    setSavingName(true);
    try {
      await onRename(trimmedName);
      setSavedBaseName(trimmedName);
      setEditedName(undefined);
      libraryService.updateLibraryName?.(trimmedName);
      await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('googleDrive.settingsNameSaved'),
        variant: 'success',
      });
    } catch (cause) {
      await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: errorMessage(cause),
        variant: 'error',
      });
    } finally {
      setSavingName(false);
    }
  };

  const reauthorize = async () => {
    if (reauthorizing) return;
    setReauthorizing(true);
    try {
      const nextEmail = await onReauthorize();
      if (nextEmail) setUpdatedEmail(nextEmail);
      await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('googleDrive.settingsReauthorized'),
        variant: 'success',
      });
    } catch (cause) {
      if (!(cause instanceof GoogleOAuthCancelledError)) {
        await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
          message: errorMessage(cause),
          variant: 'error',
        });
      }
    } finally {
      setReauthorizing(false);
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
            value: localize('googleDrive.title'),
          },
        ]
      : []),
    {
      id: 'root-id',
      type: 'label',
      title: localize('googleDrive.settingsRootId'),
      variant: 'strong',
      value: shortGoogleDriveRootId(config.rootId),
    },
    {
      id: 'account',
      type: 'custom',
      title: localize('googleDrive.settingsAccount'),
      description: displayEmail ?? localize('googleDrive.settingsAccountUnknown'),
      control: (
        <Button
          size="sm"
          variant="secondary"
          loading={reauthorizing}
          onClick={() => void reauthorize()}
        >
          {localize(
            reauthorizing ? 'googleDrive.settingsReauthorizing' : 'googleDrive.settingsReauthorize',
          )}
        </Button>
      ),
    },
    {
      id: 'local-name',
      type: 'custom',
      title: localize('googleDrive.settingsLocalName'),
      control: (
        <div className="flex items-center gap-2">
          <Input
            className="w-44"
            disabled={savingName}
            placeholder={localize('onboarding.namePlaceholder')}
            value={nameDraft}
            onChange={(event) => setEditedName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void saveLocalName();
              }
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={!canSaveName}
            loading={savingName}
            onClick={() => void saveLocalName()}
          >
            {localize('googleDrive.settingsSaveName')}
          </Button>
        </div>
      ),
    },
    ...extraItems,
  ];

  return <SettingsGroup title={localize('settings.libraryStorage')} items={storageItems} />;
}
