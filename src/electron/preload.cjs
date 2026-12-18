// @ts-check
const { contextBridge, ipcRenderer } = require('electron');
/** @typedef {import('./common/electronBridge').ElectronBridge} Bridge */

/** @param {unknown} error */
function stripIpcError(error) {
  if (!(error instanceof Error)) return error;
  const message = error.message.replace(
    /^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/,
    '',
  );
  return message === error.message ? error : new Error(message);
}

// 沙盒 preload 只能加载 Electron 内建模块。具名命令表随共享接口一起接受类型检查。
/**
 * @template {string} K
 * @param {string} channel
 * @param {Record<K,true>} names
 * @returns {Record<K,(...args:unknown[])=>Promise<any>>}
 */
function commands(channel, names) {
  return /** @type {Record<K,(...args:unknown[])=>Promise<any>>} */ (
    Object.fromEntries(
      Object.keys(names).map((name) => [
        name,
        (/** @type {unknown[]} */ ...args) =>
          ipcRenderer.invoke(channel, name, ...args).catch((error) => {
            throw stripIpcError(error);
          }),
      ]),
    )
  );
}
/**
 * @param {(change:import('./common/electronBridge').DesktopChange)=>void} listener
 */
function onChange(listener) {
  /** @type {(event:Electron.IpcRendererEvent,change:import('./common/electronBridge').DesktopChange)=>void} */
  const notify = (_event, change) => listener(change);
  ipcRenderer.on('hb:changed', notify);
  return () => ipcRenderer.removeListener('hb:changed', notify);
}
/** @type {Bridge} */
const bridge = {
  runtime: {
    os: process.platform === 'win32' ? 'windows' : process.platform === 'linux' ? 'linux' : 'macos',
    // 与 ELECTRON_PACKAGED_ARGUMENT 一致，由主进程通过 additionalArguments 传入。
    packaged: process.argv.includes('--hamsterbase-packaged'),
    version: process.argv
      .find((arg) => arg.startsWith('--hamsterbase-version='))
      ?.slice('--hamsterbase-version='.length),
  },
  clipboard: { writeText: (text) => ipcRenderer.invoke('hb:clipboard-write', text) },
  updates: {
    ...commands(
      'hb:updates',
      /** @satisfies {Record<Exclude<keyof Bridge['updates'],'onChange'>,true>} */ ({
        getState: true,
        ignore: true,
        download: true,
        install: true,
      }),
    ),
    onChange: (listener) =>
      onChange((change) => {
        if (typeof change === 'object' && 'update' in change) listener(change.update);
      }),
  },
  inboxServer: {
    ...commands(
      'hb:inbox-server',
      /** @satisfies {Record<Exclude<keyof Bridge['inboxServer'],'onChange'>,true>} */ ({
        getState: true,
        setEnabled: true,
        regenerateToken: true,
      }),
    ),
    onChange: (listener) =>
      onChange((change) => {
        if (typeof change === 'object' && 'inboxServer' in change) listener(change.inboxServer);
      }),
  },
  legacyFolderImport: {
    ...commands(
      'hb:legacy-folder-import',
      /** @satisfies {Record<Exclude<keyof Bridge['legacyFolderImport'],'onChange'>,true>} */ ({
        chooseFolder: true,
        start: true,
        stop: true,
      }),
    ),
    onChange: (listener) =>
      onChange((change) => {
        if (typeof change === 'object' && 'legacyFolderImport' in change)
          listener(change.legacyFolderImport);
      }),
  },
  desktopPreferences: {
    ...commands(
      'hb:desktop-preferences',
      /** @satisfies {Record<Exclude<keyof Bridge['desktopPreferences'],'onChange'>,true>} */ ({
        getState: true,
        setOpenAtLogin: true,
        setMinimizeToTray: true,
      }),
    ),
    onChange: (listener) =>
      onChange((change) => {
        if (typeof change === 'object' && 'desktopPreferences' in change)
          listener(change.desktopPreferences);
      }),
  },
  window: {
    ...commands(
      'hb:window',
      /** @satisfies {Record<keyof import('./common/electronBridge').ElectronWindowCommands,true>} */ ({
        isFullScreen: true,
      }),
    ),
    onFullScreenChange: (listener) =>
      onChange((change) => {
        if (typeof change === 'object' && 'fullScreen' in change) listener(change.fullScreen);
      }),
    onBeforeQuit(listener) {
      const save = async () => {
        try {
          await listener();
        } catch (error) {
          console.error(error);
        } finally {
          ipcRenderer.send('hb:before-quit-done');
        }
      };
      ipcRenderer.on('hb:before-quit', save);
      return () => ipcRenderer.removeListener('hb:before-quit', save);
    },
  },
  folders: commands(
    'hb:folders',
    /** @satisfies {Record<keyof Bridge['folders'], true>} */ ({
      target: true,
      list: true,
      chooseFolder: true,
      validateFolder: true,
      prepareS3: true,
      listGoogleDriveLibraries: true,
      exportPreparedRecoveryFile: true,
      create: true,
      pickExisting: true,
      open: true,
      forget: true,
      picker: true,
      close: true,
      reveal: true,
      setBackgroundDownload: true,
      rename: true,
      reauthorizeGoogleDrive: true,
      syncState: true,
      sync: true,
      syncCloud: true,
      requestSync: true,
      networkChanged: true,
      setSyncPaused: true,
      cacheBytes: true,
      connection: true,
      connectionQr: true,
    }),
  ),
  documents: commands(
    'hb:documents',
    /** @satisfies {Record<keyof Bridge['documents'], true>} */ ({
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
    }),
  ),
  ebooks: commands(
    'hb:ebooks',
    /** @satisfies {Record<keyof Bridge['ebooks'], true>} */ ({
      entries: true,
      ready: true,
      readEbook: true,
      readChunk: true,
      readCover: true,
      restoreEbook: true,
      importEbook: true,
      edit: true,
      sync: true,
    }),
  ),
  onWebpageSaved(listener) {
    return onChange((change) => {
      if (typeof change === 'object' && 'webpageSaved' in change) listener(change.webpageSaved);
    });
  },
  onChange(listener) {
    return onChange((change) => {
      if (
        typeof change !== 'object' ||
        !(
          'update' in change ||
          'inboxServer' in change ||
          'legacyFolderImport' in change ||
          'desktopPreferences' in change ||
          'fullScreen' in change ||
          'webpageSaved' in change
        )
      )
        listener(change);
    });
  },
};
contextBridge.exposeInMainWorld('hamsterbaseDesktop', bridge);
