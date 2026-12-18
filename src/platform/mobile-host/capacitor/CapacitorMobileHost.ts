import { currentBrowserTheme, onDidChangeBrowserTheme } from '@/base/browser/browserPreferences';
import { localize } from '@/base/locales/nls';
import { registerPlugin } from '@capacitor/core';
import { Emitter } from '@hamsterbase/foundation/event';
import type { MobileHost } from '../common/mobileHost';
import { MobileBridgeFiles } from '../common/MobileBridgeFiles';
import { mobileBridgeRequest } from '../common/mobileBridgeRequest';
import type { NativePlugin, SystemBarInsets } from './nativePlugin';

function applySystemBarInsets(insets: SystemBarInsets): void {
  const { style } = document.documentElement;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    style.setProperty(`--hb-android-inset-${side}`, `${insets[side]}px`);
  }
}

export async function createCapacitorMobileHost(platform: 'android' | 'ios'): Promise<MobileHost> {
  const plugin = registerPlugin<NativePlugin>('HamsterBaseHost');
  const files = new MobileBridgeFiles(plugin);
  const active = new Emitter<boolean>();
  const clipboardFocus = new Emitter<void>();
  const back = new Emitter<void>();
  const syncSystemBars = () =>
    plugin
      .setSystemBarsAppearance({ lightBackground: currentBrowserTheme() === 'light' })
      .catch((error: unknown) => console.warn('同步系统栏外观失败', error));
  onDidChangeBrowserTheme(() => void syncSystemBars());
  let receivedInsetsChange = false;
  if (platform === 'android') {
    await plugin.addListener('clipboardFocus', () => clipboardFocus.fire());
    await plugin.addListener('systemBarInsetsChange', (insets) => {
      receivedInsetsChange = true;
      applySystemBarInsets(insets);
    });
  }
  const [{ debug, isIPad, hideTranslationEntries, systemBarInsets }] = await Promise.all([
    plugin.info(),
    plugin.addListener('activeChange', ({ active: value }) => active.fire(value)),
    plugin.addListener('back', () => back.fire()),
    syncSystemBars(),
  ]);
  if (!receivedInsetsChange && systemBarInsets) applySystemBarInsets(systemBarInsets);
  return {
    platform,
    isIPad: platform === 'ios' && isIPad === true,
    debug,
    files,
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
      async capture(url) {
        const result = await plugin.captureWebpage({
          url,
          dark: currentBrowserTheme() === 'dark',
          labels: {
            cancel: localize('common.cancel'),
            updateWebView: localize('import.updateWebView'),
            captureError: localize('import.captureError'),
            save: localize('import.saveSnapshot'),
            hint: localize('import.captureHint'),
            saving: localize('upload.saving'),
            back: localize('import.back'),
            forward: localize('import.forward'),
            reload: localize('import.reload'),
            stop: localize('import.stop'),
          },
        });
        if (!result.path) return undefined;
        try {
          const bytes = await files.readFile(result.path);
          if (!bytes?.length) throw new Error(localize('mobile.incompleteRead'));
          return {
            file: new File([bytes], platform === 'ios' ? 'capture.webarchive' : 'capture.mht'),
            url: result.url,
            title: result.title,
          };
        } finally {
          await files.remove(result.path);
        }
      },
    },
    saveFile:
      platform === 'ios'
        ? async (bytes, fileName) => {
            const id = crypto.randomUUID();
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
    minimize: platform === 'android' ? () => plugin.minimize() : undefined,
    request: mobileBridgeRequest(files, plugin),
  };
}
