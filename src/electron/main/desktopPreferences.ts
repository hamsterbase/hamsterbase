import { app } from 'electron';
import path from 'node:path';
import { z } from 'zod';
import type { DesktopPreferencesState } from '@/core/desktopPreferences';
import { localize } from '@/base/locales/nls';
import { missing, readJson, writeJson } from '@hamsterbase/library/node';

const LOGIN_LAUNCH_ARGUMENT = '--at-login';
const HIDDEN_LAUNCH_ARGUMENT = '--hidden';

const storedSchema = z.object({
  version: z.literal(1),
  minimizeToTray: z.boolean(),
  openAtLogin: z.boolean().default(false),
  registeredExecPath: z.string().optional(),
});

function supportsOpenAtLogin(): boolean {
  return process.platform === 'darwin' || process.platform === 'win32';
}

function readOsOpenAtLogin(execPath?: string): boolean {
  const loginSettings = execPath
    ? app.getLoginItemSettings({ path: execPath })
    : app.getLoginItemSettings();
  // Windows 传入 --at-login 参数时 openAtLogin 要求参数完全匹配，需用 executableWillLaunchAtLogin。
  return Boolean(
    process.platform === 'win32'
      ? loginSettings.executableWillLaunchAtLogin
      : loginSettings.openAtLogin,
  );
}

export class DesktopPreferences {
  private readonly file: string;
  private writeQueue: Promise<void> = Promise.resolve();
  private registeredExecPath?: string;
  state: DesktopPreferencesState = {
    openAtLogin: false,
    openAtLoginSupported: supportsOpenAtLogin(),
    minimizeToTray: false,
  };

  constructor(
    userData: string,
    private readonly onDidChange: (state: DesktopPreferencesState) => void,
  ) {
    this.file = path.join(userData, 'desktop-preferences.json');
  }

  async start(): Promise<void> {
    let minimizeToTray = false;
    let openAtLogin = false;
    try {
      const parsed = storedSchema.parse(await readJson(this.file));
      minimizeToTray = parsed.minimizeToTray;
      openAtLogin = parsed.openAtLogin;
      this.registeredExecPath = parsed.registeredExecPath;
    } catch (error) {
      if (!missing(error)) console.error(error);
    }
    const openAtLoginSupported = supportsOpenAtLogin();
    this.state = {
      openAtLogin: openAtLoginSupported ? openAtLogin : false,
      openAtLoginSupported,
      minimizeToTray,
    };
    if (openAtLoginSupported && app.isPackaged) {
      try {
        const syncedOpenAtLogin = await this.syncPackagedLoginItem();
        this.state = { ...this.state, openAtLogin: syncedOpenAtLogin };
      } catch (error) {
        console.error(error);
      }
    }
  }

  refreshFromOs(): void {
    if (!this.state.openAtLoginSupported || !app.isPackaged) return;
    let openAtLogin: boolean;
    try {
      openAtLogin = readOsOpenAtLogin();
    } catch {
      return;
    }
    if (openAtLogin === this.state.openAtLogin) return;
    if (process.platform === 'win32') {
      this.registeredExecPath = openAtLogin ? process.execPath : undefined;
    }
    const next: DesktopPreferencesState = { ...this.state, openAtLogin };
    this.state = next;
    this.onDidChange(this.state);
    void this.enqueue(() => this.persist(this.state)).catch(console.error);
  }

  wasOpenedHidden(): boolean {
    if (!this.state.minimizeToTray) return false;
    if (
      process.argv.includes(LOGIN_LAUNCH_ARGUMENT) ||
      process.argv.includes(HIDDEN_LAUNCH_ARGUMENT)
    )
      return true;
    if (process.platform === 'darwin' && app.isPackaged) {
      try {
        return Boolean(app.getLoginItemSettings().wasOpenedAtLogin);
      } catch {
        return false;
      }
    }
    return false;
  }

  setOpenAtLogin(enabled: boolean): Promise<DesktopPreferencesState> {
    return this.enqueue(async () => {
      if (typeof enabled !== 'boolean') {
        throw new TypeError(localize('desktop.invalidPreference'));
      }
      if (!this.state.openAtLoginSupported) {
        throw new Error(localize('desktop.openAtLoginUnsupported'));
      }
      if (enabled === this.state.openAtLogin) return this.state;
      let actualEnabled = enabled;
      if (app.isPackaged) {
        this.applyLoginItemSettings(enabled);
        const loginSettings = app.getLoginItemSettings();
        actualEnabled = Boolean(
          process.platform === 'win32'
            ? loginSettings.executableWillLaunchAtLogin
            : loginSettings.openAtLogin,
        );
        if (
          process.platform === 'darwin' &&
          enabled &&
          loginSettings.status === 'requires-approval'
        ) {
          throw new Error(localize('desktop.openAtLoginRequiresApproval'));
        }
        if (actualEnabled !== enabled) {
          throw new Error(localize('desktop.openAtLoginFailed'));
        }
        if (process.platform === 'win32') {
          this.registeredExecPath = actualEnabled ? process.execPath : undefined;
        }
      }
      const next: DesktopPreferencesState = { ...this.state, openAtLogin: actualEnabled };
      await this.persist(next);
      this.state = next;
      this.onDidChange(this.state);
      return this.state;
    });
  }

  setMinimizeToTray(enabled: boolean): Promise<DesktopPreferencesState> {
    return this.enqueue(async () => {
      if (typeof enabled !== 'boolean') {
        throw new TypeError(localize('desktop.invalidPreference'));
      }
      if (enabled === this.state.minimizeToTray) return this.state;
      const next: DesktopPreferencesState = { ...this.state, minimizeToTray: enabled };
      await this.persist(next);
      this.state = next;
      this.onDidChange(this.state);
      return this.state;
    });
  }

  private async syncPackagedLoginItem(): Promise<boolean> {
    let openAtLogin = readOsOpenAtLogin();
    // Windows 便携版升级到新目录后，若旧目录启动项仍启用，则覆盖到当前可执行文件。
    if (
      process.platform === 'win32' &&
      !openAtLogin &&
      this.registeredExecPath &&
      this.registeredExecPath !== process.execPath &&
      readOsOpenAtLogin(this.registeredExecPath)
    ) {
      this.applyLoginItemSettings(true);
      openAtLogin = readOsOpenAtLogin();
      this.registeredExecPath = openAtLogin ? process.execPath : undefined;
      await this.persist({ ...this.state, openAtLogin });
    } else if (
      process.platform === 'win32' &&
      openAtLogin &&
      this.registeredExecPath !== process.execPath
    ) {
      this.registeredExecPath = process.execPath;
      await this.persist({ ...this.state, openAtLogin });
    }
    return openAtLogin;
  }

  private applyLoginItemSettings(openAtLogin: boolean): void {
    if (process.platform === 'darwin') {
      app.setLoginItemSettings({ openAtLogin });
    } else if (process.platform === 'win32') {
      app.setLoginItemSettings({
        openAtLogin,
        path: process.execPath,
        args: openAtLogin ? [LOGIN_LAUNCH_ARGUMENT] : [],
      });
    }
  }

  private persist(state: DesktopPreferencesState): Promise<void> {
    return writeJson(this.file, {
      version: 1,
      minimizeToTray: state.minimizeToTray,
      openAtLogin: state.openAtLogin,
      ...(this.registeredExecPath ? { registeredExecPath: this.registeredExecPath } : {}),
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.catch(() => undefined).then(task);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
