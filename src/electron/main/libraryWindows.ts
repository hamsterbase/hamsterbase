import { encodeLibraryConnectionQr } from '@hamsterbase/pairing';
import {
  listGoogleDriveFolderLibraries,
  prepareS3Folder,
  type LibraryDocuments,
  type FolderCreation,
  type FolderWindowTarget,
  type RecentFolder,
  type FolderLibrary,
} from '@hamsterbase/library';
import {
  writePrivateFile,
  createFolderLibrary,
  inspectFolder,
  validateEmptyFolder,
  validateTargetFolder,
} from '@hamsterbase/library/node';
import { invokeDocument } from '@/electron/common/documentCommands';
import { recoveryFileName, recoveryFileText } from '@/base/recoveryFile';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { buildTrayMenu, refreshUpdateMenu, updateLibraryMenus } from './libraryMenus';
import { AppUpdater } from './appUpdater';
import { DesktopPreferences } from './desktopPreferences';
import {
  app,
  BrowserWindow,
  ipcMain,
  clipboard,
  dialog,
  nativeImage,
  shell,
  Tray,
  type IpcMainInvokeEvent,
} from 'electron';
import { once } from 'node:events';
import path from 'node:path';
import {
  ELECTRON_PACKAGED_ARGUMENT,
  ELECTRON_VERSION_ARGUMENT_PREFIX,
  type ElectronFolderCommands,
  type ElectronEbookCommands,
  type DesktopChange,
  type ElectronBridge,
} from '@/electron/common/electronBridge';
import { openDesktopFolderLibrary } from './folderLibrary';
import type { ChooseDirectory } from '@/platform/file-dialog/common/fileDialog';
import { LibraryRegistry } from './libraryRegistry';
import { FolderInbox } from './FolderInbox';
import { importDirectSnapshot } from './importInboxWebpage';
import { InboxLibraryClosedError, InboxServer, type InboxTargetResolution } from './inboxServer';
import { runLegacyHamsterbaseFolderImport } from './legacyHamsterbaseFolder';

type Picker = Extract<FolderWindowTarget, { kind: 'picker' }>;
const documentMethods = {
  entries: true,
  ready: true,
  entry: true,
  searchIndex: true,
  localSnapshot: true,
  readWebpage: true,
  importWebpage: true,
  importUrl: true,
  replaceSnapshot: true,
  edit: true,
  readWebpageInfo: true,
  readAllAnnotations: true,
  snapshot: true,
  fixSummary: true,
  sync: true,
  readTranslationConfig: true,
  saveTranslationConfig: true,
  views: true,
  editView: true,
} satisfies Record<keyof LibraryDocuments, true>;
const ebookMethods = {
  entries: true,
  ready: true,
  readEbook: true,
  readChunk: true,
  readCover: true,
  restoreEbook: true,
  importEbook: true,
  edit: true,
  sync: true,
} satisfies Record<keyof ElectronEbookCommands, true>;
interface Session {
  window: BrowserWindow;
  target: FolderWindowTarget;
  library?: FolderLibrary;
  inbox?: FolderInbox;
  importQueue?: Promise<unknown>;
  legacyImportAbort?: AbortController;
  legacyImportRun?: Promise<unknown>;
  closing?: Promise<void>;
  closed?: boolean;
  syncPause?: ReturnType<FolderLibrary['acquireSyncPause']>;
}

export class LibraryWindows {
  private readonly sessions = new Map<number, Session>();
  private readonly closingSessions = new Set<Promise<void>>();
  private readonly failures = new Map<string, string>();
  private readonly forceClosing = new WeakSet<BrowserWindow>();
  private tray?: Tray;
  private activeLibraryFolder?: string;
  private lastHiddenLibraryFolder?: string;
  private opening: Promise<unknown> = Promise.resolve();
  private quitting = false;
  private quitReady = false;
  private readonly desktopPreferences = new DesktopPreferences(
    app.getPath('userData'),
    (desktopPreferences) => {
      this.notify({ desktopPreferences });
      this.syncTray();
    },
  );
  private readonly updater = new AppUpdater(
    (update, previous) => {
      this.notify({ update });
      if (update.status !== previous.status || update.automatic !== previous.automatic)
        refreshUpdateMenu(update);
    },
    (install) => this.quitAfterSaving(install),
  );
  private readonly inboxServer = new InboxServer(
    app.getPath('userData'),
    (scope) => this.resolveInboxTarget(scope),
    (inboxServer) => this.notify({ inboxServer }),
  );
  constructor(
    private readonly registry: LibraryRegistry,
    private readonly url: URL,
    private readonly chooseDirectory: ChooseDirectory<BrowserWindow>,
  ) {}

  private recent(): RecentFolder[] {
    return this.registry.recent.map((entry) => ({
      scope: entry.scope,
      folder: entry.folder,
      name: entry.name,
      synced: entry.synced,
      syncProvider: entry.syncProvider,
      open: !!this.byFolder(entry.folder),
      error: this.failures.get(entry.folder),
    }));
  }
  private byFolder(folder: string) {
    return [...this.sessions.values()].find((session) => session.library?.folder === folder);
  }
  private createInboxTarget(session: Session) {
    return {
      importSnapshot: (fileName: string, bytes: Uint8Array<ArrayBuffer>, fallbackUrl?: string) => {
        const previous = session.importQueue ?? Promise.resolve();
        const task = previous
          .catch(() => undefined)
          .then(async () => {
            if (session.closed || !session.library || session.window.isDestroyed()) {
              throw new InboxLibraryClosedError();
            }
            try {
              await session.library.ensureInitialDiskSynced();
              if (session.closed || !session.library || session.window.isDestroyed()) {
                throw new InboxLibraryClosedError();
              }
              const result = await importDirectSnapshot(
                session.library.documents,
                fileName,
                bytes,
                fallbackUrl,
              );
              if (!session.closed && result.status !== 'duplicate') {
                this.notify({ documents: { kind: 'item', id: result.id } }, session);
                this.notify(
                  { webpageSaved: { source: 'inbox_http', format: result.format, count: 1 } },
                  session,
                );
              }
              return result;
            } catch (error) {
              if (session.closed || session.window.isDestroyed()) {
                throw new InboxLibraryClosedError();
              }
              throw error;
            }
          });
        session.importQueue = task.catch(() => undefined);
        return task;
      },
    };
  }
  private resolveInboxTarget(scope?: string): InboxTargetResolution {
    if (scope) {
      const matches = [...this.sessions.values()].filter(
        (session) => !session.closed && session.library?.scope === scope,
      );
      if (matches.length === 0) return { kind: 'missing' };
      if (matches.length > 1) return { kind: 'ambiguous' };
      return { kind: 'ok', target: this.createInboxTarget(matches[0]!) };
    }
    if (this.activeLibraryFolder) {
      const active = this.byFolder(this.activeLibraryFolder);
      if (active && !active.closed && active.library) {
        return { kind: 'ok', target: this.createInboxTarget(active) };
      }
    }
    for (const entry of this.registry.recent) {
      const session = this.byFolder(entry.folder);
      if (session && !session.closed && session.library) {
        return { kind: 'ok', target: this.createInboxTarget(session) };
      }
    }
    const fallback = [...this.sessions.values()].find(
      (session) => !session.closed && session.library,
    );
    return fallback
      ? { kind: 'ok', target: this.createInboxTarget(fallback) }
      : { kind: 'no-open-library' };
  }
  private fallbackActiveLibraryFolder() {
    for (const entry of this.registry.recent) {
      if (this.byFolder(entry.folder)?.library) return entry.folder;
    }
    return [...this.sessions.values()].find((session) => session.library)?.library?.folder;
  }
  private pickerSession() {
    return [...this.sessions.values()].find((session) => session.target.kind === 'picker');
  }
  private focus(s: Session) {
    if (s.window.isMinimized()) s.window.restore();
    s.window.show();
    s.window.focus();
  }
  private notify(change: DesktopChange, session?: Session) {
    for (const item of session ? [session] : this.sessions.values())
      if (!item.window.isDestroyed()) item.window.webContents.send('hb:changed', change);
  }
  private update() {
    this.notify('libraries');
    this.menus();
    void this.registry.save().catch(console.error);
  }
  private menus() {
    updateLibraryMenus(
      this.recent(),
      (page) => this.picker({ page }),
      (folder) => this.openRecent(folder),
      this.updater,
    );
    this.refreshTrayMenu();
  }

  private createTrayIcon() {
    const source = nativeImage.createFromPath(
      path.join(app.getAppPath(), 'dist-electron', 'tray-icon.png'),
    );
    if (process.platform === 'darwin') {
      const icon = nativeImage.createEmpty();
      icon.addRepresentation({
        scaleFactor: 1,
        buffer: source.resize({ width: 18, height: 18, quality: 'best' }).toPNG(),
      });
      icon.addRepresentation({
        scaleFactor: 2,
        buffer: source.resize({ width: 36, height: 36, quality: 'best' }).toPNG(),
      });
      return icon;
    }
    return source.resize({ width: 16, height: 16, quality: 'best' });
  }

  private refreshTrayMenu() {
    if (!this.tray || this.tray.isDestroyed()) return;
    this.tray.setContextMenu(
      buildTrayMenu(
        this.recent(),
        () => this.showFromTray(),
        () => this.picker(),
        (folder) => this.openRecent(folder),
      ),
    );
  }

  private syncTray() {
    if (this.desktopPreferences.state.minimizeToTray) {
      if (!this.tray || this.tray.isDestroyed()) {
        const tray = new Tray(this.createTrayIcon());
        tray.setToolTip('HamsterBase');
        if (process.platform !== 'darwin') {
          tray.on('click', () => {
            void this.showFromTray();
          });
        }
        this.tray = tray;
      }
      this.refreshTrayMenu();
    } else {
      for (const session of this.sessions.values()) {
        if (!session.window.isDestroyed() && !session.window.isVisible()) session.window.show();
      }
      if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
      this.tray = undefined;
    }
  }

  keepsRunningInTray() {
    return Boolean(this.tray && !this.tray.isDestroyed());
  }

  async showFromTray() {
    const isHiddenLibrary = (session?: Session) =>
      Boolean(session?.library && !session.window.isDestroyed() && !session.window.isVisible());
    const lastHidden = this.lastHiddenLibraryFolder
      ? this.byFolder(this.lastHiddenLibraryFolder)
      : undefined;
    const active = this.activeLibraryFolder ? this.byFolder(this.activeLibraryFolder) : undefined;
    const candidate =
      (isHiddenLibrary(lastHidden) ? lastHidden : undefined) ??
      [...this.sessions.values()].find((session) => isHiddenLibrary(session)) ??
      (active && !active.window.isDestroyed() ? active : undefined) ??
      [...this.sessions.values()].find(
        (session) => session.library && !session.window.isDestroyed(),
      ) ??
      this.pickerSession();
    if (candidate && !candidate.window.isDestroyed()) {
      this.focus(candidate);
      return;
    }
    await this.openLastUsed();
  }

  async activateFromExternal() {
    const hasHiddenLibrary = [...this.sessions.values()].some(
      (session) => session.library && !session.window.isDestroyed() && !session.window.isVisible(),
    );
    if (hasHiddenLibrary) {
      await this.showFromTray();
      return;
    }
    await this.picker();
  }

  private async saveBeforeQuit({ window, library }: Session) {
    if (!library || window.isDestroyed() || window.webContents.isLoadingMainFrame()) return;
    // pagehide 时主进程可能已退出。先等资料库窗口写回进度，失去响应的窗口不能阻塞退出。
    const contents = window.webContents;
    const saved = once(contents.mainFrame.ipc, 'hb:before-quit-done', {
      signal: AbortSignal.timeout(3000),
    });
    contents.send('hb:before-quit');
    await saved;
  }

  private async quitAfterSaving(install?: () => void) {
    if (this.quitting) return;
    this.quitting = true;
    let inboxSuspended = false;
    let closingLibraries = false;
    try {
      if (install) await this.opening.catch(() => undefined);
      await Promise.all(
        [...this.sessions.values()].map((session) =>
          this.saveBeforeQuit(session).catch(console.error),
        ),
      );
      await this.registry.save().catch((error) => {
        if (install) throw error;
        console.error(error);
      });
      if (install) {
        inboxSuspended = await this.inboxServer.suspend().catch((error) => {
          console.error(error);
          return false;
        });
        closingLibraries = true;
        await Promise.all([
          ...this.closingSessions,
          ...[...this.sessions.values()].map((session) => {
            session.closed = true;
            session.inbox?.close();
            return this.closeSessionLibrary(session);
          }),
        ]);
      } else {
        await Promise.all([
          this.inboxServer.close().catch(console.error),
          ...this.closingSessions,
          ...[...this.sessions.values()].map((session) => {
            session.legacyImportAbort?.abort();
            return session.legacyImportRun?.catch(() => undefined);
          }),
        ]);
      }
      this.quitReady = true;
      if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
      this.tray = undefined;
      if (install) install();
      else app.quit();
    } catch (error) {
      this.quitting = false;
      this.quitReady = false;
      this.syncTray();
      if (inboxSuspended && !closingLibraries) void this.inboxServer.resume().catch(console.error);
      throw error;
    }
  }

  private async make(target: FolderWindowTarget, library?: FolderLibrary, hidden = false) {
    const picker = target.kind === 'picker';
    const window = new BrowserWindow({
      title: library?.info.name ?? 'HamsterBase',
      width: picker ? 860 : 1200,
      height: picker ? 700 : 800,
      minWidth: picker ? 640 : 600,
      minHeight: 470,
      resizable: !picker,
      show: false,
      ...(process.platform === 'darwin'
        ? {
            titleBarStyle: 'hidden' as const,
            trafficLightPosition: { x: 14, y: 12 },
          }
        : {}),
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(app.getAppPath(), 'dist-electron', 'preload.cjs'),
        additionalArguments: app.isPackaged
          ? [ELECTRON_PACKAGED_ARGUMENT, `${ELECTRON_VERSION_ARGUMENT_PREFIX}${app.getVersion()}`]
          : [],
      },
    });
    const contents = window.webContents;
    const session: Session = { window, target, library };
    const id = contents.id;
    this.sessions.set(id, session);
    contents.on('will-navigate', (event) => {
      if (!this.trusted(event.url)) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url }) => {
      const target = URL.parse(url);
      if (target?.protocol === 'https:' || target?.protocol === 'http:')
        void shell.openExternal(target.href).catch(console.error);
      return { action: 'deny' };
    });
    if (library) {
      this.activeLibraryFolder = library.folder;
      const releaseRendererSyncPause = () => {
        if (!session.syncPause) return;
        const pause = session.syncPause;
        session.syncPause = undefined;
        void pause.resume(true).catch(console.error);
      };
      // 渲染页重载或崩溃时自动解除主进程同步暂停，避免资料库长期卡在暂停态。
      contents.on('did-navigate', () => {
        session.legacyImportAbort?.abort();
        releaseRendererSyncPause();
      });
      contents.on('render-process-gone', () => {
        session.legacyImportAbort?.abort();
        releaseRendererSyncPause();
      });
      session.inbox = new FolderInbox(
        library,
        (id) => this.notify({ documents: { kind: 'item', id } }, session),
        (format, count) =>
          this.notify({ webpageSaved: { source: 'inbox_folder', format, count } }, session),
      );
      window.on('focus', () => {
        this.activeLibraryFolder = library.folder;
        if (this.lastHiddenLibraryFolder === library.folder)
          this.lastHiddenLibraryFolder = undefined;
        this.desktopPreferences.refreshFromOs();
        void inspectFolder(library.folder)
          .then((source) => {
            if (source.scope !== library.scope)
              throw new Error(localize('folder.error.markerMismatch'));
          })
          .catch((error) => {
            if (!window.isDestroyed() && !this.quitting) void this.unavailable(session, error);
          });
        const entry = this.registry.get(library.folder);
        if (entry && !this.quitting) {
          entry.lastUsed = Date.now();
          this.update();
        }
      });
    } else {
      window.on('focus', () => {
        if (!this.quitting) void this.checkRecentFolders();
      });
    }
    window.on('enter-full-screen', () => this.notify({ fullScreen: true }, session));
    window.on('leave-full-screen', () => this.notify({ fullScreen: false }, session));
    if (library) {
      window.on('close', (event) => {
        if (
          this.quitting ||
          this.forceClosing.has(window) ||
          !this.desktopPreferences.state.minimizeToTray
        )
          return;
        event.preventDefault();
        this.lastHiddenLibraryFolder = library.folder;
        // macOS 全屏窗口直接 hide 会留下黑屏空间，需先退出全屏再隐藏。
        if (process.platform === 'darwin' && window.isFullScreen()) {
          window.once('leave-full-screen', () => {
            if (!this.quitting && !window.isDestroyed()) window.hide();
          });
          window.setFullScreen(false);
        } else {
          window.hide();
        }
      });
    }
    window.on('closed', () => {
      session.closed = true;
      session.inbox?.close();
      this.sessions.delete(id);
      if (library && this.activeLibraryFolder === library.folder) {
        this.activeLibraryFolder = this.fallbackActiveLibraryFolder();
      }
      if (library && this.lastHiddenLibraryFolder === library.folder) {
        this.lastHiddenLibraryFolder = undefined;
      }
      void this.closeSessionLibrary(session);
      if (!this.quitting) this.update();
    });
    window.once('ready-to-show', () => {
      if (!window.isDestroyed() && !hidden) window.show();
    });
    try {
      await window.loadURL(this.url.href);
    } catch (error) {
      if (!window.isDestroyed()) window.destroy();
      throw error;
    }
    return session;
  }
  private closeSessionLibrary(session: Session): Promise<void> {
    if (session.closing) return session.closing;
    const task = (async () => {
      session.legacyImportAbort?.abort();
      await session.legacyImportRun?.catch(() => undefined);
      await session.library?.close();
    })();
    session.closing = task;
    this.closingSessions.add(task);
    void task.finally(() => {
      this.closingSessions.delete(task);
    });
    return task;
  }
  private async unavailable(session: Session, error: unknown) {
    const lib = session.library!;
    this.failures.set(lib.folder, errorMessage(error));
    this.forceClosing.add(session.window);
    session.window.close();
    await this.picker();
    this.update();
  }
  async picker(options: Partial<Picker> = {}) {
    const existing = this.pickerSession();
    const target: Picker = { kind: 'picker', ...options };
    if (existing) {
      if (Object.keys(options).length) {
        existing.target = target;
        this.notify('target', existing);
      }
      this.focus(existing);
      return;
    }
    await this.make(target);
    void this.checkRecentFolders();
  }
  private async checkRecentFolders() {
    let metadataChanged = false;
    for (const entry of this.registry.recent) {
      if (this.byFolder(entry.folder)) continue;
      try {
        const source = await inspectFolder(entry.folder);
        if (source.scope !== entry.scope) throw new Error(localize('folder.error.markerMismatch'));
        if (this.registry.syncMetadata(entry.folder, source.syncProvider)) {
          metadataChanged = true;
        }
        this.failures.delete(entry.folder);
      } catch (error) {
        if (this.registry.get(entry.folder)?.scope === entry.scope)
          this.failures.set(entry.folder, (error as Error).message);
      }
    }
    if (metadataChanged) void this.registry.save().catch(console.error);
    this.notify('libraries');
  }
  private async openFolder(folder: string, expected?: string, fromPicker = false, hidden = false) {
    const operation = this.opening
      .catch(() => undefined)
      .then(async () => {
        const source = await inspectFolder(folder);
        if (expected && expected !== source.scope)
          throw new Error(localize('folder.error.markerMismatch'));
        const known = this.byFolder(source.folder);
        if (!known) {
          const library = await openDesktopFolderLibrary(
            source,
            app.getPath('userData'),
            (documents) => {
              const session = this.byFolder(source.folder);
              if (!session) return;
              session.target = { ...session.target, kind: 'library', library: library.info };
              this.notify(documents ? { documents } : 'sync', session);
            },
          );
          library.ebooks?.onDidChange?.((initialSyncComplete = false) => {
            const session = this.byFolder(source.folder);
            if (session) this.notify({ ebooks: { initialSyncComplete } }, session);
          });
          this.registry.register(library.info);
          await this.make({ kind: 'library', library: library.info }, library, hidden);
        }
        this.failures.delete(source.folder);
        const picker = fromPicker ? this.pickerSession()?.window : undefined;
        if (picker) {
          // 选库窗口关闭时系统会重新分配焦点，等它关闭后再激活目标库。
          const closed = once(picker, 'closed');
          picker.close();
          await closed;
        }
        if (known && !this.quitting && !known.window.isDestroyed() && !hidden) this.focus(known);
        this.update();
      });
    this.opening = operation;
    return operation;
  }
  private async openRecent(folder: string, fromPicker = false, hidden = false) {
    const entry = this.registry.get(folder);
    if (!entry) throw new Error(localize('folder.error.unknownLibrary'));
    try {
      await this.openFolder(entry.folder, entry.scope, fromPicker, hidden);
    } catch (error) {
      this.failures.set(folder, (error as Error).message);
      const session = this.byFolder(folder);
      if (session) {
        this.forceClosing.add(session.window);
        session.window.close();
      }
      await this.picker();
      this.update();
    }
  }
  async openExternal(folder: string) {
    try {
      await this.openFolder(folder, undefined, true);
    } catch (error) {
      await this.picker({ error: (error as Error).message });
    }
  }
  private async pick(session: Session) {
    const folder = await this.chooseDirectory(session.window);
    if (!folder) return;
    await this.openFolder(folder, undefined, true);
  }
  private trusted(value: string) {
    const url = URL.parse(value);
    return url?.protocol === this.url.protocol && url.host === this.url.host;
  }
  private sender(event: IpcMainInvokeEvent) {
    const session = this.sessions.get(event.sender.id);
    if (
      !session ||
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      !this.trusted(event.senderFrame.url)
    )
      throw new Error(localize('folder.error.windowDenied'));
    return session;
  }
  private manager(s: Session): ElectronFolderCommands {
    const picker = () => {
      if (s.target.kind !== 'picker') throw new Error(localize('folder.error.pickerRequired'));
      return s.target;
    };
    const library = () => {
      if (!s.library) throw new Error(localize('folder.error.libraryClosed'));
      return s.library;
    };
    const exportRecoveryFile = async (phrase: string) => {
      const result = await dialog.showSaveDialog(s.window, { defaultPath: recoveryFileName });
      if (!result.canceled && result.filePath)
        await writePrivateFile(result.filePath, recoveryFileText(phrase));
    };
    return {
      target: async () => s.target,
      list: async () => this.recent(),
      chooseFolder: async () => {
        const target = picker();
        const directory = await this.chooseDirectory(s.window, { allowCreate: true });
        if (!directory) return;
        const folder = await validateEmptyFolder(directory);
        s.target = { ...target, selectedFolder: folder };
        return folder;
      },
      validateFolder: (name) => validateTargetFolder(picker().selectedFolder, name),
      prepareS3: (connection) => {
        picker();
        return prepareS3Folder(connection);
      },
      listGoogleDriveLibraries: (tokens) => {
        picker();
        const existingScopes = new Set(this.registry.recent.map((item) => item.scope));
        return listGoogleDriveFolderLibraries(tokens, existingScopes);
      },
      exportPreparedRecoveryFile: (phrase) => {
        picker();
        return exportRecoveryFile(phrase);
      },
      create: async (options: FolderCreation) => {
        const target = picker();
        const folder = await createFolderLibrary(target.selectedFolder, options);
        await this.openFolder(folder, undefined, true);
      },
      open: (folder) => this.openRecent(folder, true),
      pickExisting: () => this.pick(s),
      forget: async (folder) => {
        picker();
        if (this.byFolder(folder)) throw new Error(localize('folder.error.closeWindow'));
        this.registry.forget(folder);
        this.failures.delete(folder);
        this.update();
      },
      picker: (page) => this.picker({ page }),
      close: async () => s.window.close(),
      reveal: async (registeredFolder) => {
        const folder = registeredFolder
          ? this.registry.get(registeredFolder)?.folder
          : library().folder;
        if (folder) shell.showItemInFolder(folder);
      },
      setBackgroundDownload: (kind, enabled) => library().setBackgroundDownload(kind, enabled),
      rename: async (name) => {
        const lib = library();
        await lib.renameLocal(name);
        if (!s.window.isDestroyed()) s.window.setTitle(lib.info.name);
        this.registry.register(lib.info);
        this.update();
      },
      reauthorizeGoogleDrive: async (tokens) => {
        const lib = library();
        await lib.reauthorizeGoogleDrive(tokens);
        this.registry.register(lib.info);
        this.update();
      },
      syncState: async () => library().syncState,
      sync: () => library().sync(),
      syncCloud: () => library().syncCloud(),
      networkChanged: async (state) => library().networkChanged(state),
      requestSync: async (reason) => library().requestSync(reason),
      setSyncPaused: async (paused, syncOnResume) => {
        if (paused) s.syncPause ??= library().acquireSyncPause();
        else {
          const pause = s.syncPause;
          s.syncPause = undefined;
          await pause?.resume(syncOnResume);
        }
      },
      cacheBytes: () => library().cacheBytes(),
      connection: async () => library().connectionDetails(),
      connectionQr: async () => encodeLibraryConnectionQr(library().connectionDetails()),
    };
  }

  async start() {
    const updaterReady = this.updater.start();
    const inboxServerReady = this.inboxServer.start();
    const desktopPreferencesReady = this.desktopPreferences.start();
    const updates = {
      getState: async () => {
        await updaterReady;
        return this.updater.state;
      },
      ignore: (version) => this.updater.ignore(version),
      download: () => this.updater.download(),
      install: () => this.updater.install(),
    } satisfies Omit<ElectronBridge['updates'], 'onChange'>;
    const inboxServer = {
      getState: async () => {
        await inboxServerReady;
        return this.inboxServer.state;
      },
      setEnabled: (enabled) => this.inboxServer.setEnabled(enabled),
      regenerateToken: () => this.inboxServer.regenerateToken(),
    } satisfies Omit<ElectronBridge['inboxServer'], 'onChange'>;
    const desktopPreferences = {
      getState: async () => {
        await desktopPreferencesReady;
        return this.desktopPreferences.state;
      },
      setOpenAtLogin: (enabled) => this.desktopPreferences.setOpenAtLogin(enabled),
      setMinimizeToTray: (enabled) => this.desktopPreferences.setMinimizeToTray(enabled),
    } satisfies Omit<ElectronBridge['desktopPreferences'], 'onChange'>;
    ipcMain.handle('hb:updates', (event, method: keyof typeof updates, ...args: unknown[]) => {
      this.sender(event);
      if (!Object.hasOwn(updates, method))
        throw new Error(localize('folder.error.unknownOperation'));
      return Reflect.apply(updates[method], updates, args);
    });
    ipcMain.handle(
      'hb:inbox-server',
      (event, method: keyof typeof inboxServer, ...args: unknown[]) => {
        this.sender(event);
        if (!Object.hasOwn(inboxServer, method))
          throw new Error(localize('folder.error.unknownOperation'));
        return Reflect.apply(inboxServer[method], inboxServer, args);
      },
    );
    ipcMain.handle('hb:legacy-folder-import', async (event, method: string, ...args: unknown[]) => {
      const session = this.sender(event);
      if (method === 'chooseFolder') {
        return this.chooseDirectory(session.window);
      }
      if (method === 'stop') {
        session.legacyImportAbort?.abort();
        return;
      }
      if (method === 'start') {
        if (session.closed || !session.library) {
          throw new Error(localize('folder.error.libraryClosed'));
        }
        if (session.legacyImportAbort) {
          throw new Error(localize('legacyFolderImport.alreadyRunning'));
        }
        const folder = typeof args[0] === 'string' ? args[0] : '';
        const controller = new AbortController();
        session.legacyImportAbort = controller;
        const library = session.library;
        const run = library.batch(() =>
          runLegacyHamsterbaseFolderImport(library, folder, controller.signal, (state) => {
            if (!session.closed) this.notify({ legacyFolderImport: state }, session);
          }),
        );
        session.legacyImportRun = run;
        try {
          return await run;
        } finally {
          if (session.legacyImportAbort === controller) {
            session.legacyImportAbort = undefined;
          }
          if (session.legacyImportRun === run) {
            session.legacyImportRun = undefined;
          }
        }
      }
      throw new Error(localize('folder.error.unknownOperation'));
    });
    ipcMain.handle(
      'hb:desktop-preferences',
      (event, method: keyof typeof desktopPreferences, ...args: unknown[]) => {
        this.sender(event);
        if (!Object.hasOwn(desktopPreferences, method))
          throw new Error(localize('folder.error.unknownOperation'));
        return Reflect.apply(desktopPreferences[method], desktopPreferences, args);
      },
    );
    ipcMain.handle('hb:window', (event, method: string) => {
      const session = this.sender(event);
      if (method === 'isFullScreen') return session.window.isFullScreen();
      throw new Error(localize('folder.error.unknownOperation'));
    });
    ipcMain.handle('hb:clipboard-write', (event, text: string) => {
      this.sender(event);
      clipboard.writeText(text);
    });
    ipcMain.handle('hb:folders', (event, method: string, ...args: unknown[]) => {
      const operations = this.manager(this.sender(event));
      if (!Object.hasOwn(operations, method))
        throw new Error(localize('folder.error.unknownOperation'));
      return Reflect.apply(operations[method as keyof ElectronFolderCommands], operations, args);
    });
    ipcMain.handle('hb:ebooks', (event, method: string, ...args: unknown[]) => {
      const operations = this.sender(event).library?.ebooks;
      if (!operations || !Object.hasOwn(ebookMethods, method))
        throw new Error(localize('folder.error.documentDenied'));
      const operation = operations[method as keyof ElectronEbookCommands];
      return invokeDocument(() => Reflect.apply(operation, operations, args));
    });
    ipcMain.handle('hb:documents', (event, method: string, ...args: unknown[]) => {
      const session = this.sender(event);
      const operations = session.library?.documents;
      if (!operations || !Object.hasOwn(documentMethods, method))
        throw new Error(localize('folder.error.documentDenied'));
      const operation = operations[method as keyof typeof operations];
      if (!operation) throw new Error(localize('folder.error.documentDenied'));
      return invokeDocument(() => Reflect.apply(operation, operations, args));
    });
    app.on('before-quit', (event) => {
      if (this.quitReady) return;
      event.preventDefault();
      if (this.updater.state.status === 'installing') return;
      void this.quitAfterSaving().catch(console.error);
    });
    app.on('activate', () => {
      const hasVisible = [...this.sessions.values()].some(
        (session) => !session.window.isDestroyed() && session.window.isVisible(),
      );
      if (!hasVisible) void this.showFromTray();
    });
    const interrupted = this.registry.state.starting;
    this.registry.state.starting = true;
    await Promise.all([
      this.registry.save(),
      updaterReady,
      inboxServerReady,
      desktopPreferencesReady,
    ]);
    this.syncTray();
    this.menus();
    if (interrupted || this.registry.loadError || process.argv.includes('--library-picker')) {
      await this.picker({
        error:
          this.registry.loadError ??
          (interrupted ? localize('folder.error.startupInterrupted') : undefined),
      });
    } else await this.openLastUsed(this.desktopPreferences.wasOpenedHidden());
    this.registry.state.starting = false;
    await this.registry.save();
  }
  private async openLastUsed(hidden = false) {
    const recent = this.registry.recent[0];
    if (recent) await this.openRecent(recent.folder, false, hidden);
    else await this.picker();
  }
}
