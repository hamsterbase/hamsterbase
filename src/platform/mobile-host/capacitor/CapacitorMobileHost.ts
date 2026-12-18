import {
  currentBrowserTheme,
  getNativeThemePreference,
  onDidChangeBrowserTheme,
  type BrowserTheme,
} from '@/base/browser/browserPreferences';
import { folderCatalogCache } from '@hamsterbase/library';
import { randomUuid } from '@hamsterbase/base';
import { captureMobileWebpage } from '../common/captureMobileWebpage';
import { registerPlugin } from '@capacitor/core';
import { Emitter } from '@hamsterbase/foundation/event';
import type { MobileHost, MobileVolumeKeyDirection } from '../common/mobileHost';
import { MobileBridgeFiles } from '../common/MobileBridgeFiles';
import { mobileBridgeRequest } from '../common/mobileBridgeRequest';
import type { NativePlugin, SystemBarInsets } from './nativePlugin';

function applySystemBarInsets(insets: SystemBarInsets): void {
  const { style } = document.documentElement;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    style.setProperty(`--m-safe-${side}`, `${insets[side]}px`);
  }
}

export async function createCapacitorMobileHost(platform: 'android' | 'ios'): Promise<MobileHost> {
  const plugin = registerPlugin<NativePlugin>('HamsterBaseHost');
  const active = new Emitter<boolean>();
  const clipboardFocus = new Emitter<void>();
  const back = new Emitter<void>();
  const volumeKey = new Emitter<MobileVolumeKeyDirection>();
  let volumeKeyEnabled = false;
  const setVolumeKeyEnabled = (enabled: boolean) => {
    if (enabled === volumeKeyEnabled) return;
    volumeKeyEnabled = enabled;
    void plugin.setVolumeKeyPaging({ enabled }).catch((error: unknown) => {
      console.warn('同步音量键翻页状态失败', error);
    });
  };
  let surfaceTheme: BrowserTheme | undefined;
  let hideStatusBar = false;
  let lastKey = '';
  const syncAppearance = () => {
    const lightBackground = (surfaceTheme ?? currentBrowserTheme()) !== 'dark';
    const themePreference = getNativeThemePreference();
    const key = `${lightBackground}:${themePreference ?? ''}:${hideStatusBar}`;
    if (key === lastKey) return Promise.resolve();
    lastKey = key;
    return plugin
      .setSystemBarsAppearance({ lightBackground, themePreference, hideStatusBar })
      .catch((error: unknown) => {
        lastKey = '';
        console.warn('同步原生外观失败', error);
      });
  };
  onDidChangeBrowserTheme(() => void syncAppearance());
  let receivedInsetsChange = false;
  if (platform === 'android') {
    await plugin.addListener('clipboardFocus', () => clipboardFocus.fire());
    await plugin.addListener('systemBarInsetsChange', (insets) => {
      receivedInsetsChange = true;
      applySystemBarInsets(insets);
    });
    await plugin.addListener('volumeKey', ({ direction }) => {
      if (direction === 'up' || direction === 'down') volumeKey.fire(direction);
    });
  }
  const [
    {
      debug,
      version,
      canCheckUpdates,
      isIPad,
      hideTranslationEntries,
      systemBarInsets,
      privateFileToken,
    },
  ] = await Promise.all([
    plugin.info(),
    plugin.addListener('activeChange', ({ active: value }) => active.fire(value)),
    plugin.addListener('back', () => back.fire()),
    syncAppearance(),
  ]);
  const files = new MobileBridgeFiles(plugin, privateFileToken);
  if (!receivedInsetsChange && systemBarInsets) applySystemBarInsets(systemBarInsets);
  return {
    platform,
    isIPad: platform === 'ios' && isIPad === true,
    debug,
    version: version || undefined,
    appUpdate:
      platform === 'android'
        ? {
            currentVersion: version || undefined,
            canCheckUpdates: !debug && Boolean(version) && canCheckUpdates === true,
            fetchManifest: () => plugin.fetchUpdateManifest(),
            openDownload: (url) => plugin.openExternal({ url }),
          }
        : undefined,
    files,
    createCatalogCache: (replicaDirectory, scope) =>
      folderCatalogCache(files, replicaDirectory, scope),
    readBatteryLevel: async () => (await plugin.readBatteryLevel()).percent,
    async searchIndex(libraryId, request) {
      const { rows } = await plugin.searchIndex({
        libraryId,
        op: request.op,
        input: JSON.stringify(request.op === 'remove' ? request.ids : request),
      });
      return JSON.parse(rows);
    },
    webImport: {
      platform,
      hideTranslationEntries: platform === 'ios' && hideTranslationEntries === true,
      readClipboard: (previous, manual = false) => plugin.readClipboard({ previous, manual }),
      copy: (text) => plugin.copyText({ text }),
      fetchUrlMetadata: async (url) => (await plugin.fetchUrlMetadata({ url })).title,
      openExternal: (url) => plugin.openExternal({ url }),
      sharedBookmarks:
        platform === 'ios'
          ? {
              list: async () => (await plugin.pendingBookmarks()).items,
              remove: (name) => plugin.removeBookmark({ name }),
            }
          : undefined,
      capture: (url) =>
        captureMobileWebpage(
          url,
          files,
          platform === 'ios' ? 'capture.webarchive' : 'capture.mht',
          (args) => plugin.captureWebpage(args),
        ),
    },
    saveFile:
      platform === 'ios'
        ? async (bytes, fileName) => {
            const id = randomUuid();
            const path = '.tmp-' + id + '-in';
            try {
              await files.writeFile(path, bytes);
              return (await plugin.exportFile({ id, fileName })).saved;
            } finally {
              await files.remove(path);
            }
          }
        : undefined,
    legacyData: {
      detect: async () => (await plugin.detectLegacyData()).exists,
      async exportArchive(onProgress) {
        const listener = await plugin.addListener('legacyExportProgress', onProgress);
        try {
          return await plugin.exportLegacyData({ suggestedName: 'hamsterbase-legacy-data.zip' });
        } finally {
          await listener.remove();
        }
      },
      cancelExport: () => plugin.cancelLegacyDataExport(),
      deleteData: () => plugin.deleteLegacyData(),
    },
    onActiveChange: active.event,
    onBack: back.event,
    onClipboardFocus: platform === 'android' ? clipboardFocus.event : undefined,
    openExternal: (url) => plugin.openExternal({ url }),
    setSurfaceTheme: (theme, hidden = false) => {
      surfaceTheme = theme;
      hideStatusBar = hidden;
      void syncAppearance();
    },
    volumeKey:
      platform === 'android'
        ? {
            setEnabled: setVolumeKeyEnabled,
            onKey: volumeKey.event,
          }
        : undefined,
    minimize: platform === 'android' ? () => plugin.minimize() : undefined,
    request: mobileBridgeRequest(files, plugin),
  };
}
