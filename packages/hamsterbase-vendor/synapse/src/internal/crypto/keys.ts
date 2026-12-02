import {
  generateMnemonic,
  mnemonicToEntropy,
  validateMnemonic,
} from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';

import { asBytes, toHex, utf8 } from '../bytes.js';
import type { Bytes } from '../bytes.js';

const HKDF_SALT = utf8('hamsterbase/aurelia');
const SCOPE_INFO = utf8('hamsterbase/vesper');
const DATA_KEY_INFO = utf8('hamsterbase/lumen');

export interface LibraryKeys {
  /** 64 位小写十六进制，远端 Library 根路径。 */
  readonly libraryScope: string;
  /** AES-256-GCM 数据密钥。 */
  readonly dataKey: CryptoKey;
}

export function generateRecoveryPhrase(): string {
  return generateMnemonic(wordlist, 128);
}

export function normalizeRecoveryPhrase(phrase: string): string {
  return phrase
    .normalize('NFKD')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

/** 只解析协议支持的 12 词、128 位熵 BIP39 英文恢复短语。 */
function parseRecoveryPhrase(phrase: string): Bytes | undefined {
  const normalized = normalizeRecoveryPhrase(phrase);
  if (
    normalized.split(' ').length !== 12
    || !validateMnemonic(normalized, wordlist)
  ) {
    return undefined;
  }
  const entropy = asBytes(mnemonicToEntropy(normalized, wordlist));
  if (entropy.byteLength !== 16) {
    return undefined;
  }
  return entropy;
}

export function isValidRecoveryPhrase(phrase: string): boolean {
  return parseRecoveryPhrase(phrase) !== undefined;
}

async function hkdfBits(
  rootKey: CryptoKey,
  info: Bytes,
): Promise<ArrayBuffer> {
  return crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info },
    rootKey,
    256,
  );
}

/** 从恢复短语派生 libraryScope 与 dataKey。协议校验失败时抛错。 */
export async function deriveLibraryKeys(
  recoveryPhrase: string,
): Promise<LibraryKeys> {
  const entropy = parseRecoveryPhrase(recoveryPhrase);
  if (entropy === undefined) {
    throw new Error('invalid recovery phrase');
  }
  const rootKey = await crypto.subtle.importKey(
    'raw',
    entropy,
    'HKDF',
    false,
    ['deriveBits'],
  );

  const [scopeBytes, dataKeyBytes] = await Promise.all([
    hkdfBits(rootKey, SCOPE_INFO),
    hkdfBits(rootKey, DATA_KEY_INFO),
  ]);

  const dataKey = await crypto.subtle.importKey(
    'raw',
    dataKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
  return {
    libraryScope: toHex(new Uint8Array(scopeBytes)),
    dataKey,
  };
}
