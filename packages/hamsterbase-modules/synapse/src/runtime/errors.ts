import { CacheLimitError } from './cache.js';
import { SummaryError } from '../sync/index.js';
import { CorruptAssetChunkError, UnsupportedFormatError } from '../index.js';

function statusOf(error: Error): number | undefined {
  const failure = error as Error & {
    status?: number;
    $metadata?: { httpStatusCode?: number };
  };
  return failure.status ?? failure.$metadata?.httpStatusCode;
}

/** fetch、Node 传输层和 S3 SDK 对同一次断网或网关不可用使用不同的错误类型。 */
export function isStorageUnavailableError(error: unknown): boolean {
  return unavailable(error, []);
}

function unavailable(error: unknown, parents: readonly Error[]): boolean {
  if (!(error instanceof Error) || parents.includes(error)) return false;
  if (error instanceof SummaryError || error instanceof UnsupportedFormatError) return false;
  // 只有整组都可按离线处理时才降级，不能隐藏其中的鉴权、格式或投影错误。
  if (error instanceof AggregateError)
    return (
      error.errors.length > 0 &&
      error.errors.every((part) => unavailable(part, [...parents, error]))
    );
  const status = statusOf(error);
  if (status !== undefined) return [502, 503, 504].includes(status);
  if (['NetworkError', 'TimeoutError', 'ServiceUnavailable'].includes(error.name)) return true;
  const code = (error as Error & { code?: string }).code ?? '';
  if (/^(ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT)/.test(code))
    return true;
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) return true;
  return unavailable(error.cause, [...parents, error]);
}

/** 调度器自动重试判定。权限、配额、格式和摘要投影错误不应盲目退避重试。 */
export function isRetryableSyncError(error: unknown): boolean {
  if (!(error instanceof Error)) return true;
  if (
    error instanceof CacheLimitError ||
    error instanceof CorruptAssetChunkError ||
    error instanceof SummaryError ||
    error instanceof UnsupportedFormatError
  )
    return false;
  if (error instanceof AggregateError) return error.errors.some(isRetryableSyncError);
  const status = statusOf(error);
  if (status === 403 && 'retryable' in error && error.retryable === true) return true;
  if (status !== undefined && status >= 400 && status < 500)
    return [408, 425, 429].includes(status);
  return ![
    'AccessDenied',
    'InvalidAccessKeyId',
    'SignatureDoesNotMatch',
    'GoogleAuthRevokedError',
    'GoogleDriveQuotaExceededError',
  ].includes(error.name);
}
