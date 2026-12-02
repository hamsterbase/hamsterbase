import { gunzip, gzip } from 'fflate';

import type { Bytes } from './bytes.js';

export function gzipBytes(bytes: Uint8Array): Promise<Bytes> {
  return new Promise((resolve, reject) => {
    gzip(bytes, { mtime: 0 }, (error, result) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(result);
    });
  });
}

/**
 * 解压 gzip；输出缓冲区比上限多一个字节，用于识别超限结果。
 */
export function gunzipBytes(
  bytes: Uint8Array,
  maxBytes: number,
): Promise<Bytes> {
  return new Promise((resolve, reject) => {
    // `gunzip` passes options through to `gunzipSync` in its worker. Supplying
    // `out` caps decompression at one byte beyond the accepted size.
    const options = {
      consume: false,
      out: new Uint8Array(maxBytes + 1),
    };
    gunzip(bytes, options, (error, result) => {
      if (error) {
        reject(error);
        return;
      }
      if (result.byteLength > maxBytes) {
        reject(
          new Error(`decompressed size exceeds limit of ${maxBytes} bytes`),
        );
        return;
      }
      resolve(result.slice() as Bytes);
    });
  });
}
