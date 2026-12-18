import { asBytes, concatBytes } from '../bytes.js';
import type { Bytes } from '../bytes.js';
import { UnsupportedFormatError } from '../../shared.js';

const ENVELOPE_VERSION = 0x01;
const NONCE_LENGTH = 12;
/** GCM 认证标签长度。 */
const TAG_LENGTH = 16;
/** 版本 + nonce + 空明文密文（仅标签）。 */
const MIN_ENVELOPE_LENGTH = 1 + NONCE_LENGTH + TAG_LENGTH;

export class UnknownEnvelopeVersionError extends Error {}

/** 以密文信封加密：版本 0x01 + 随机 12 字节 nonce + AES-256-GCM 密文。 */
export async function sealEnvelope(dataKey: CryptoKey, plaintext: Uint8Array): Promise<Bytes> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LENGTH) as Bytes);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    dataKey,
    asBytes(plaintext),
  );
  return concatBytes([Uint8Array.of(ENVELOPE_VERSION), nonce, new Uint8Array(ciphertext)]);
}

/**
 * 解开密文信封。版本高于当前实现时抛 UnsupportedFormatError，其他未知版本或
 * 认证失败时抛普通错误；调用方均不得删除对应远端对象。
 */
export async function openEnvelope(dataKey: CryptoKey, envelope: Uint8Array): Promise<Bytes> {
  if (envelope.byteLength < MIN_ENVELOPE_LENGTH) {
    throw new Error('envelope too short');
  }
  if (envelope[0]! > ENVELOPE_VERSION) {
    throw new UnsupportedFormatError(envelope[0]!);
  }
  if (envelope[0] !== ENVELOPE_VERSION) {
    throw new UnknownEnvelopeVersionError(`unknown envelope version: ${envelope[0]}`);
  }
  const body = asBytes(envelope);
  const nonce = body.subarray(1, 1 + NONCE_LENGTH);
  const ciphertext = body.subarray(1 + NONCE_LENGTH);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: nonce },
    dataKey,
    ciphertext,
  );
  return new Uint8Array(plaintext) as Bytes;
}
