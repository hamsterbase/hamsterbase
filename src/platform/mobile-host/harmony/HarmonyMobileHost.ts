import {
  currentBrowserTheme,
  getBrowserThemePreference,
  onDidChangeBrowserTheme,
  type BrowserTheme,
} from '@/base/browser/browserPreferences';
import { localize } from '@/base/locales/nls';
import { Emitter } from '@hamsterbase/foundation/event';
import { MobileBridgeFiles } from '../common/MobileBridgeFiles';
import { mobileBridgeRequest } from '../common/mobileBridgeRequest';
import type { MobileHost } from '../common/mobileHost';
import type { MobileNativeBridge } from '../common/mobileNativeBridge';
import { captureMobileWebpage } from '../common/captureMobileWebpage';
import type { HarmonyBridge } from './harmonyBridge';

export async function createHarmonyMobileHost(bridge: HarmonyBridge): Promise<MobileHost> {
  async function call<T>(method: string, options: object = {}): Promise<T> {
    const reply: T & { error?: string } = JSON.parse(
      await bridge.invoke(method, JSON.stringify(options)),
    );
    if (reply.error)
      throw Object.assign(
        new Error(localize('mobile.hostOperationFailed', { operation: method })),
        {
          code: reply.error,
        },
      );
    return reply;
  }

  const native: MobileNativeBridge = {
    readFile: (args) => call('readFile', args),
    writeFile: (args) => call('writeFile', args),
    closeFile: (args) => call('closeFile', args),
    rename: (args) => call('rename', args),
    remove: (args) => call('remove', args),
    readdir: (args) => call('readdir', args),
    size: (args) => call('size', args),
    removeTree: (args) => call('removeTree', args),
    cleanTemporaryFiles: () => call('cleanTemporaryFiles'),
    request: (args) => call('request', args),
    abort: (args) => call('abort', args),
  };
  let surfaceTheme: BrowserTheme | undefined;
  let lastKey = '';
  const syncAppearance = () => {
    const lightBackground = (surfaceTheme ?? currentBrowserTheme()) === 'light';
    const themePreference = getBrowserThemePreference();
    const key = `${lightBackground}:${themePreference ?? ''}`;
    if (key === lastKey) return Promise.resolve();
    lastKey = key;
    return call('setStartupTheme', { lightBackground, themePreference }).catch((error: unknown) => {
      lastKey = '';
      console.warn('同步启动主题失败', error);
    });
  };
  onDidChangeBrowserTheme(() => void syncAppearance());
  const [{ debug }] = await Promise.all([call<{ debug: boolean }>('info'), syncAppearance()]);
  const files = new MobileBridgeFiles(native);
  const active = new Emitter<boolean>();
  const back = new Emitter<void>();
  window.addEventListener('hamsterbase-foreground', () => active.fire(true));
  window.addEventListener('hamsterbase-background', () => active.fire(false));
  window.addEventListener('hamsterbase-back', (event) => {
    event.preventDefault();
    back.fire();
  });
  return {
    platform: 'harmony',
    isIPad: false,
    debug,
    files,
    request: mobileBridgeRequest(files, native),
    async searchIndex(libraryId, request) {
      const { rows } = await call<{ rows: string }>('searchIndex', {
        libraryId,
        op: request.op,
        input: JSON.stringify(request.op === 'remove' ? request.ids : request),
      });
      return JSON.parse(rows);
    },
    webImport: {
      platform: 'harmony',
      readClipboard: (previous, manual = false) => call('readClipboard', { previous, manual }),
      copy: (text) => call('copyText', { text }),
      async fetchUrlMetadata(url) {
        const { title } = await call<{ title: string }>('fetchUrlMetadata', { url });
        return new DOMParser().parseFromString('<title>' + title + '</title>', 'text/html').title;
      },
      openExternal: (url) => call('openExternal', { url }),
      capture: (url) =>
        captureMobileWebpage(url, files, 'capture.mht', (args) => call('captureWebpage', args)),
    },
    openExternal: (url) => call('openExternal', { url }),
    setSurfaceTheme: (theme) => {
      surfaceTheme = theme;
      void syncAppearance();
    },
    minimize: () => call('minimize'),
    onActiveChange: active.event,
    onBack: back.event,
  };
}
