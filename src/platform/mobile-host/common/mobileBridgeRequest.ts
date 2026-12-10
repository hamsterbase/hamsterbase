import { localize } from '@/base/locales/nls';
import { throwIfAborted } from '@/base/utils/abortSignal';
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
    const abort = () => {
      void plugin.abort({ id }).catch(() => undefined);
    };
    try {
      throwIfAborted(signal);
      if (body) await files.writeFile(input, body);
      throwIfAborted(signal);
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
      throwIfAborted(signal);
      const bytes = await files.readFile(output);
      throwIfAborted(signal);
      if (!bytes) throw new Error(localize('mobile.incompleteRead'));
      return { ...result, bytes };
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Request aborted', 'AbortError');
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
  };
}
