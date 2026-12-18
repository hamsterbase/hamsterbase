import { isStorageUnavailableError, MissingAssetChunkError } from '@hamsterbase/domain';
import { localize } from '@/base/locales/nls';
import { toSyncError } from '@hamsterbase/library';

// ipcRenderer.invoke 和 contextBridge 都会丢掉异常的类型和附加字段。
// 主进程先翻译同步错误，仅把需要由阅读器决定如何展示的缺失内容作为值传递。
type Unavailable = { readonly type: 'hb:storage-unavailable' };
type Command<F> = F extends (...args: infer A) => Promise<infer R>
  ? (...args: A) => Promise<R | Unavailable>
  : never;
export type DocumentCommands<T> = { [K in keyof T]: Command<T[K]> };

export async function invokeDocument<T>(run: () => T): Promise<Awaited<T> | Unavailable> {
  try {
    return await run();
  } catch (error) {
    if (isStorageUnavailableError(error) || error instanceof MissingAssetChunkError)
      return { type: 'hb:storage-unavailable' };
    throw toSyncError(error);
  }
}

export function documentProxy<T>(commands: DocumentCommands<T>): T {
  const proxy: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
  for (const [name, command] of Object.entries(commands ?? {})) {
    if (typeof command !== 'function') continue;
    proxy[name] = async (...args) => {
      const result = await Reflect.apply(command, commands, args);
      if (result?.type === 'hb:storage-unavailable')
        throw new DOMException(localize('library.syncError'), 'NetworkError');
      return result;
    };
  }
  return proxy as T;
}
