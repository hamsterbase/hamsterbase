import { localize } from '@/base/locales/nls';
import type { MobileHost } from './mobileHost';
import type { MobileBridgeFiles } from './MobileBridgeFiles';
import type { MobileNativeBridge } from './mobileNativeBridge';

export function mobileBridgeRequest(
  files: MobileBridgeFiles,
  plugin: MobileNativeBridge,
): MobileHost['request'] {
  return async ({ url, method, headers, body, reload, connectTimeout, signal }) => {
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
