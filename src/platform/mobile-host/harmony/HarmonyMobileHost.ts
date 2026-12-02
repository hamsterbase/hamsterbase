import { localize } from '@/base/locales/nls';
import { Emitter } from '@hamsterbase/foundation/event';
import { MobileBridgeFiles } from '../common/MobileBridgeFiles';
import { mobileBridgeRequest } from '../common/mobileBridgeRequest';
import type { MobileHost } from '../common/mobileHost';
import type { MobileNativeBridge } from '../common/mobileNativeBridge';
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
  const { debug } = await call<{ debug: boolean }>('info');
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
    openExternal: (url) => call('openExternal', { url }),
    minimize: () => call('minimize'),
    onActiveChange: active.event,
    onBack: back.event,
  };
}
