import { buildQueryString, HttpResponse } from '@smithy/core/protocols';
import type { HttpRequest, HttpHandlerOptions } from '@smithy/types';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import type { S3Transport } from './createS3Remote';

/** SDK 与预签名 URL 共用宿主传输。只有 Smithy 的 query bag 需要编码一次。 */
export function mobileS3Transport(host: Pick<MobileHost, 'request'>): S3Transport {
  return {
    fetch: async (input, init) => {
      const request = new Request(input, init);
      // Chromium 105 之前没有 Request.body，不能只靠它判断有无请求体，否则 POST 正文会被丢弃。
      const bytes = new Uint8Array(await request.arrayBuffer());
      const result = await host.request({
        url: request.url,
        method: request.method,
        headers: Object.fromEntries(request.headers),
        body: bytes.byteLength > 0 || request.body ? bytes : undefined,
        reload: request.cache === 'reload' || request.cache === 'no-store',
        signal: request.signal,
      });
      const empty = request.method === 'HEAD' || [204, 205, 304].includes(result.status);
      return new Response(empty ? null : result.bytes, {
        status: result.status,
        headers: result.headers,
      });
    },
    requestHandler: {
      async handle(req: HttpRequest, options?: HttpHandlerOptions) {
        const query = buildQueryString(req.query ?? {});
        const port = req.port === undefined ? '' : ':' + req.port;
        const url =
          req.protocol + '//' + req.hostname + port + req.path + (query ? '?' + query : '');
        const body =
          req.body == null
            ? undefined
            : ArrayBuffer.isView(req.body)
              ? new Uint8Array(req.body.buffer, req.body.byteOffset, req.body.byteLength)
              : new Uint8Array(await new Response(req.body).arrayBuffer());
        const result = await host.request({
          url,
          method: req.method,
          headers: req.headers,
          body,
          connectTimeout: options?.requestTimeout,
          signal: options?.abortSignal as AbortSignal | undefined,
        });
        return {
          response: new HttpResponse({
            statusCode: result.status,
            headers: result.headers,
            body: new Blob([result.bytes]).stream(),
          }),
        };
      },
      updateHttpClientConfig() {},
      httpHandlerConfigs() {
        return {};
      },
    },
  };
}
