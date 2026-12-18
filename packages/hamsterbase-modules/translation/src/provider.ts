import type { TranslationErrorCode } from './interface.js';

export class TranslationError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly code: TranslationErrorCode = 'provider',
    readonly httpStatus?: number
  ) {
    super(message);
    this.name = 'TranslationError';
  }
}
