export const recoveryFileName = 'hamsterbase-recovery.txt';

export function recoveryFileText(phrase: string): string {
  return (
    'HamsterBase Recovery Phrase\nKeep this file private. HamsterBase cannot recover it for you.\n\n' +
    phrase +
    '\n'
  );
}
