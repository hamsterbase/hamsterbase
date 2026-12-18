import { generateMnemonic, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { normalizeRecoveryPhrase } from '@hamsterbase/domain';

export function generateRecoveryPhrase(): string {
  return generateMnemonic(wordlist, 128);
}

export function parseRecoveryPhrase(value: string): string | undefined {
  const phrase = normalizeRecoveryPhrase(value);
  return validateMnemonic(phrase, wordlist) ? phrase : undefined;
}
