/** 持有独占 ArrayBuffer 的字节串，可直接作为 WebCrypto 的 BufferSource。 */
export type Bytes = Uint8Array<ArrayBuffer>;

export function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  for (let index = 0; index < a.byteLength; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

export function utf8(text: string): Bytes {
  const encoded = new TextEncoder().encode(text);
  return encoded as Bytes;
}

export function asBytes(bytes: Uint8Array): Bytes {
  if (bytes.buffer instanceof ArrayBuffer) {
    return bytes as Bytes;
  }
  return new Uint8Array(bytes) as Bytes;
}

export function concatBytes(parts: readonly Uint8Array[]): Bytes {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const result = new Uint8Array(total) as Bytes;
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}
