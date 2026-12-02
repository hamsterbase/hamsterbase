/** fetch、Node 传输层和 S3 SDK 对同一次断网使用不同的错误类型。 */
export function isStorageUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const failure = error as Error & {
    code?: string;
    status?: number;
    $metadata?: { httpStatusCode?: number };
  };
  const status = failure.status ?? failure.$metadata?.httpStatusCode;
  if (status !== undefined) return [502, 503, 504].includes(status);
  if (['NetworkError', 'TimeoutError', 'ServiceUnavailable'].includes(error.name)) return true;
  if (
    /^(ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT)/.test(
      failure.code ?? '',
    )
  )
    return true;
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) return true;
  return error.cause !== error && isStorageUnavailable(error.cause);
}
