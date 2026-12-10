import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  type BaseWindow,
  type MenuItemConstructorOptions,
} from 'electron';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import type { RecentFolder } from '@/core/folderLibrary';
import type { AppUpdateState } from '@/platform/app-update/common/appUpdateService';
import type { AppUpdater } from './appUpdater';

export function refreshUpdateMenu(state: AppUpdateState) {
  const menu = Menu.getApplicationMenu();
  const check = menu?.getMenuItemById('app-update');
  const automatic = menu?.getMenuItemById('app-update-automatic');
  if (!check || !automatic) return;
  check.label = localize(state.status === 'checking' ? 'updates.checking' : 'updates.check');
  check.enabled = !['checking', 'downloading', 'downloaded', 'installing'].includes(state.status);
  automatic.checked = state.automatic;
  automatic.enabled = state.status !== 'disabled';
}

/** 新版提醒位于主页侧栏。设置页、选库窗口和收起的侧栏都看不到它。 */
async function showsSidebar(window?: BaseWindow) {
  if (!(window instanceof BrowserWindow) || window.isDestroyed()) return false;
  return Boolean(
    await window.webContents.executeJavaScript(
      `Boolean(document.querySelector('#desktop-primary-sidebar[data-collapsed="false"]'))`,
    ),
  );
}

async function checkFromMenu(updater: AppUpdater, window?: BaseWindow) {
  await updater.check();
  const state = updater.state;
  if (state.status === 'disabled') {
    await dialog.showMessageBox({
      message: localize(
        state.reason === 'applications' ? 'updates.moveToApplications' : 'updates.disabled',
      ),
      detail: `HamsterBase ${state.currentVersion}`,
    });
  } else if (state.status === 'not-available') {
    await dialog.showMessageBox({
      message: localize('updates.not-available'),
      detail: `HamsterBase ${state.currentVersion}`,
    });
  } else if (state.status === 'available') {
    if (await showsSidebar(window)) return;
    await dialog.showMessageBox({
      message: localize('updates.available', { version: state.version }),
      detail: state.error
        ? localize('updates.error', { message: state.error })
        : localize('updates.installFromSidebar'),
    });
  } else if (state.status === 'error') {
    await dialog.showMessageBox({
      type: 'warning',
      message: localize('updates.error', { message: state.message }),
    });
  }
}

export function updateLibraryMenus(
  entries: readonly RecentFolder[],
  showPicker: (page?: 'new') => Promise<void>,
  openRecent: (folder: string) => Promise<void>,
  updater: AppUpdater,
) {
  const recent: MenuItemConstructorOptions[] = entries.slice(0, 12).map((entry) => ({
    label: entry.name,
    click: () => {
      void openRecent(entry.folder);
    },
  }));
  const picker: MenuItemConstructorOptions = {
    label: localize('folder.manageLibraries'),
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
  if (process.platform === 'darwin') {
    template.push({
      role: 'appMenu',
      submenu: [
        { role: 'about' },
        {
          id: 'app-update',
          label: localize('updates.check'),
          click: (_item, window) => void checkFromMenu(updater, window).catch(console.error),
        },
        {
          id: 'app-update-automatic',
          label: localize('updates.automatic'),
          type: 'checkbox',
          click: (item) => {
            void updater.setAutomatic(item.checked).catch((error) => {
              refreshUpdateMenu(updater.state);
              dialog.showErrorBox(localize('updates.title'), errorMessage(error));
            });
          },
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }
  template.push(
    { role: 'fileMenu', submenu: file },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  );
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  refreshUpdateMenu(updater.state);
  app.dock?.setMenu(Menu.buildFromTemplate([picker, ...recent]));
}

export function buildTrayMenu(
  entries: readonly RecentFolder[],
  showMain: () => Promise<void>,
  showPicker: () => Promise<void>,
  openRecent: (folder: string) => Promise<void>,
): Menu {
  const recent: MenuItemConstructorOptions[] = entries.slice(0, 8).map((entry) => ({
    label: entry.name,
    click: () => {
      void openRecent(entry.folder);
    },
  }));
  const template: MenuItemConstructorOptions[] = [
    {
      label: localize('tray.showWindow'),
      click: () => {
        void showMain();
      },
    },
    {
      label: localize('folder.manageLibraries'),
      click: () => {
        void showPicker();
      },
    },
    ...(recent.length ? [{ type: 'separator' as const }, ...recent] : []),
    { type: 'separator' },
    {
      label: localize('tray.quit'),
      click: () => {
        app.quit();
      },
    },
  ];
  return Menu.buildFromTemplate(template);
}
