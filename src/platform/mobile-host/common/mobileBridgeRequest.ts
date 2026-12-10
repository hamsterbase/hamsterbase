import { localize } from '@/base/locales/nls';
import { abortReason, raceAbort, throwIfAborted } from '@/base/utils/abortSignal';
import { randomUuid } from '@/base/utils/randomUuid';
import type { MobileHost } from './mobileHost';
import type { MobileBridgeFiles } from './MobileBridgeFiles';
import type { MobileNativeBridge } from './mobileNativeBridge';

export function mobileBridgeRequest(
  files: MobileBridgeFiles,
  plugin: MobileNativeBridge,
): MobileHost['request'] {
  return async ({ url, method, headers, body, reload, connectTimeout, signal }) => {
    const id = randomUuid();
    const input = '.tmp-' + id + '-in';
    const output = '.tmp-' + id + '-out';
    let pending: Promise<unknown> | undefined;
    const removeTempFiles = () =>
      Promise.allSettled([body && files.remove(input), files.remove(output)]).then(() => undefined);
    const abort = () => {
      void plugin.abort({ id }).catch(() => undefined);
    };
    try {
      throwIfAborted(signal);
      if (body) await files.writeFile(input, body);
      throwIfAborted(signal);
      signal?.addEventListener('abort', abort, { once: true });
      const requestPromise = plugin.request({
        id,
        url,
        method,
        headers,
        hasBody: !!body,
        reload: !!reload,
        connectTimeout,
      });
      pending = requestPromise;
      const result = await raceAbort(requestPromise, signal);
      pending = undefined;
      throwIfAborted(signal);
      const bytes = await files.readFile(output);
      throwIfAborted(signal);
      if (!bytes) throw new Error(localize('mobile.incompleteRead'));
      return { ...result, bytes };
    } catch (error) {
      if (signal?.aborted) throw abortReason(signal);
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
      if (pending) {
        // 原生请求阻塞在 DNS 或线程池时先返回取消，待其结束后再删临时文件；重载时由 cleanTemporaryFiles 兜底。
        void pending.then(removeTempFiles, removeTempFiles);
      } else {
        await removeTempFiles();
      }
    }
  };
}
