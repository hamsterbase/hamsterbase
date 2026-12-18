import { localize } from '@/base/locales/nls';
import { useDesktopHamsterbaseImportDialog } from '@/library/view/overlays/DesktopHamsterbaseImportDialog/useDesktopHamsterbaseImportDialog';
import { useDesktopLegacyFolderImportDialog } from '@/library/view/overlays/DesktopLegacyFolderImportDialog/useDesktopLegacyFolderImportDialog';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { Button, SettingsGroup, Stack, type SettingsItem } from '@hamsterbase-modules/ui';
import type { ReactNode } from 'react';

export function ImportPage({
  inboxServerSettings,
  hasLegacyFolderImport,
}: {
  readonly inboxServerSettings?: ReactNode;
  readonly hasLegacyFolderImport?: boolean;
}) {
  const openHamsterbaseImport = useDesktopHamsterbaseImportDialog();
  const openLegacyFolderImport = useDesktopLegacyFolderImportDialog();

  const hamsterbaseItems: SettingsItem[] = [
    {
      id: 'hamsterbase-http-import',
      type: 'custom',
      title: localize('hamsterbaseImport.httpEntryTitle'),
      description: localize('hamsterbaseImport.entryDescription'),
      control: (
        <Button
          size="sm"
          variant="secondary"
          data-testid={desktopTestIds.hamsterbaseImportOpen}
          onClick={openHamsterbaseImport}
        >
          {localize('hamsterbaseImport.openButton')}
        </Button>
      ),
    },
    ...(hasLegacyFolderImport
      ? [
          {
            id: 'hamsterbase-folder-import',
            type: 'custom' as const,
            title: localize('legacyFolderImport.entryTitle'),
            description: localize('legacyFolderImport.entryDescription'),
            control: (
              <Button
                size="sm"
                variant="secondary"
                data-testid={desktopTestIds.legacyFolderImportOpen}
                onClick={openLegacyFolderImport}
              >
                {localize('legacyFolderImport.chooseFolderButton')}
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <header className={settingsStyles.PageHeader}>
        <h1 className={settingsStyles.Title}>{localize('import.section')}</h1>
      </header>
      <Stack gap="settings-group">
        {inboxServerSettings}
        <SettingsGroup title={localize('hamsterbaseImport.section')} items={hamsterbaseItems} />
      </Stack>
    </>
  );
}
