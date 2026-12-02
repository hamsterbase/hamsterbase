import { asBytes, toHex } from '../bytes.js';

/** 内容本身 SHA-256 的 64 位小写十六进制。 */
export async function contentHash(content: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', asBytes(content));
  return toHex(new Uint8Array(digest));
}
