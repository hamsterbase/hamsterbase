// Android 旧版系统 WebView（Chromium < 92）缺少 crypto.randomUUID，回退到 getRandomValues 生成 v4 UUID。
export function randomUuid(): string {
  const cryptoApi = globalThis.crypto;
  if (
    cryptoApi &&
    typeof cryptoApi.randomUUID === 'function' &&
    cryptoApi.randomUUID !== randomUuid
  ) {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let index = 0; index < 16; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  let hex = '';
  for (let index = 0; index < 16; index += 1) {
    hex += bytes[index]!.toString(16).padStart(2, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
