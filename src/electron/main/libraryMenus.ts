import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import { localize } from '@/base/locales/nls';
import type { RecentFolder } from '@/core/folderLibrary';

export function updateLibraryMenus(
  entries: readonly RecentFolder[],
  showPicker: (page?: 'new') => Promise<void>,
  openRecent: (folder: string) => Promise<void>,
) {
  const recent: MenuItemConstructorOptions[] = entries.slice(0, 12).map((entry) => ({
    label: entry.name,
    click: () => {
      void openRecent(entry.folder);
    },
  }));
  const picker: MenuItemConstructorOptions = {
    label: localize('libraryManagement.title'),
    accelerator: 'CmdOrCtrl+Shift+O',
    click: () => {
      void showPicker();
    },
  };
  const file: MenuItemConstructorOptions[] = [
    picker,
    {
      label: localize('folder.new') + '…',
      accelerator: 'CmdOrCtrl+N',
      click: () => {
        void showPicker('new');
      },
    },
    ...recent,
    { type: 'separator' },
    { role: 'close' },
  ];
  const template: MenuItemConstructorOptions[] = [];
  if (process.platform === 'darwin') template.push({ role: 'appMenu' });
  template.push(
    { role: 'fileMenu', submenu: file },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  );
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  app.dock?.setMenu(Menu.buildFromTemplate([picker, ...recent]));
}
