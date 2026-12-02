import { currentBrowserTheme, onDidChangeBrowserTheme } from '@/base/browser/browserPreferences';
import { localize } from '@/base/locales/nls';
import { registerPlugin } from '@capacitor/core';
import { Emitter } from '@hamsterbase/foundation/event';
import type { MobileHost, MobileHttpRequest } from '../common/mobileHost';
import { CapacitorFiles } from './CapacitorFiles';
import type { NativePlugin, SystemBarInsets } from './nativePlugin';

function applySystemBarInsets(insets: SystemBarInsets): void {
  const { style } = document.documentElement;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    style.setProperty(`--hb-android-inset-${side}`, `${insets[side]}px`);
  }
}

export async function createCapacitorMobileHost(platform: 'android' | 'ios'): Promise<MobileHost> {
  const plugin = registerPlugin<NativePlugin>('HamsterBaseHost');
  const files = new CapacitorFiles(plugin);
  const active = new Emitter<boolean>();
  const back = new Emitter<void>();
  const syncSystemBars = () =>
    plugin
      .setSystemBarsAppearance({ lightBackground: currentBrowserTheme() === 'light' })
      .catch((error: unknown) => console.warn('同步系统栏外观失败', error));
  onDidChangeBrowserTheme(() => void syncSystemBars());
  let receivedInsetsChange = false;
  if (platform === 'android') {
    await plugin.addListener('systemBarInsetsChange', (insets) => {
      receivedInsetsChange = true;
      applySystemBarInsets(insets);
    });
  }
  const [{ debug, isIPad, systemBarInsets }] = await Promise.all([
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
    openExternal: (url) => plugin.openExternal({ url }),
    minimize: platform === 'android' ? () => plugin.minimize() : undefined,
    async request({
      url,
      method,
      headers,
      body,
      reload,
      connectTimeout,
      signal,
    }: MobileHttpRequest) {
      const id = crypto.randomUUID();
      const input = '.tmp-' + id + '-in';
      const output = '.tmp-' + id + '-out';
      const abort = () => {
        void plugin.abort({ id }).catch(() => undefined);
      };
      try {
        signal?.throwIfAborted();
        if (body) await files.writeFile(input, body);
        signal?.throwIfAborted();
        signal?.addEventListener('abort', abort, { once: true });
        const result = await plugin.request({
          id,
          url,
          method,
          headers,
          hasBody: !!body,
          reload: !!reload,
          connectTimeout,
        });
        signal?.throwIfAborted();
        const bytes = await files.readFile(output);
        signal?.throwIfAborted();
        if (!bytes) throw new Error(localize('mobile.incompleteRead'));
        return { ...result, bytes };
      } catch (error) {
        if (signal?.aborted)
          throw signal.reason ?? new DOMException('Request aborted', 'AbortError');
        const code = (error as { code?: string }).code;
        if (code === 'NETWORK' || code === 'TIMEOUT') {
          const failure = new Error(
            localize(code === 'TIMEOUT' ? 'mobile.s3Timeout' : 'mobile.s3Offline'),
            { cause: error },
          );
          failure.name = code === 'TIMEOUT' ? 'TimeoutError' : 'NetworkError';
          throw failure;
        }
        throw error;
      } finally {
        signal?.removeEventListener('abort', abort);
        await Promise.all([body && files.remove(input), files.remove(output)]);
      }
    },
  };
}
