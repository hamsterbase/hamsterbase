import { http } from '@kit.NetworkKit';
import { util } from '@kit.ArkTS';
import { validateHttpUrl } from './NativeHttp';

export async function fetchTitle(url: string): Promise<string> {
  validateHttpUrl(url);
  const client = http.createHttp();
  const limit = 128 * 1024;
  try {
    const response = await client.request(url, {
      header: { 'Range': 'bytes=0-131071' },
      expectDataType: http.HttpDataType.ARRAY_BUFFER,
      usingCache: false, maxLimit: limit, connectTimeout: 3500, readTimeout: 3500,
    });
    if (response.responseCode < 200 || response.responseCode >= 300) return '';
    const headers = response.header as Record<string, string>;
    const type = headers['content-type'] || '';
    if (!/text\/html|application\/xhtml\+xml/i.test(type)) return '';
    const bytes = new Uint8Array(response.result as ArrayBuffer);
    const charset = /charset\s*=\s*["']?([^\s"';/>]+)/i;
    const declared = charset.exec(type) ?? charset.exec(util.TextDecoder.create().decodeWithStream(bytes.slice(0, 4096)));
    const html = util.TextDecoder.create(declared?.[1] || 'utf-8').decodeWithStream(bytes);
    return /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1]?.trim() ?? '';
  } finally { client.destroy(); }
}
