import { recoveryFileName, recoveryFileText } from '../recoveryFile';
import { downloadFile } from './downloadFile';

export function downloadRecoveryFile(phrase: string): void {
  downloadFile(
    new TextEncoder().encode(recoveryFileText(phrase)),
    recoveryFileName,
    'text/plain;charset=utf-8',
  );
}
