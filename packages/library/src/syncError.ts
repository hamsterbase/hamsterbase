import { localize } from '@hamsterbase/i18n';
import { observeCaughtRuntimeError } from '@hamsterbase/base';
import { DomainError, toDomainSyncError } from '@hamsterbase/domain';

export function toSyncError(value: unknown): Error {
  if (value instanceof DomainError) {
    return new Error(localize(value.code, value.variables), { cause: value.cause ?? value });
  }
  return toDomainSyncError(value, localize, observeCaughtRuntimeError);
}
