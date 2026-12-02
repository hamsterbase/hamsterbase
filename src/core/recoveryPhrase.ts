import { generateMnemonic, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { normalizeRecoveryPhrase } from '@hamsterbase-vendor/synapse';

/** 生成与 Synapse 密钥派生兼容的 12 词 BIP39 英文恢复短语。 */
export function generateRecoveryPhrase(): string {
  return generateMnemonic(wordlist, 128);
}

/** 按 Synapse 规则规范化并校验用户输入的恢复短语。 */
export function parseRecoveryPhrase(value: string): string | undefined {
  const phrase = normalizeRecoveryPhrase(value);
  return validateMnemonic(phrase, wordlist) ? phrase : undefined;
}
