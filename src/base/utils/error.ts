const FETCH_NETWORK_TYPE_ERROR =
  /^(?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?|network error)$/i;

const USER_INPUT_TYPE_ERROR =
  /(?:Invalid header value|Invalid character in header field|non ISO-8859-1 code point|not a (?:legal|valid) HTTP header|Invalid URL|Failed to construct 'URL'|Failed to execute '(?:fetch|setRequestHeader|append|set)' on '(?:Window|WorkerGlobalScope|XMLHttpRequest|Headers)')/i;

const BINARY_BOUNDS_RANGE_ERROR =
  /(?:bounds of the DataView|Invalid DataView length|offset is out of bounds|source array is too long|Invalid typed array length|byte length)/i;

export type CaughtRuntimeErrorObserver = (error: Error) => void;

let caughtRuntimeErrorObserver: CaughtRuntimeErrorObserver | undefined;

export function setCaughtRuntimeErrorObserver(
  observer: CaughtRuntimeErrorObserver | undefined,
): void {
  caughtRuntimeErrorObserver = observer;
}

export function isFetchNetworkTypeError(type: string, message: string): boolean {
  return type === 'TypeError' && FETCH_NETWORK_TYPE_ERROR.test(message.trim());
}

export function formatErrorText(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === 'object' && cause !== null && 'message' in cause) {
    const message = (cause as { readonly message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  try {
    return String(cause);
  } catch {
    return 'Unknown error';
  }
}

function isRuntimeProgrammingError(error: Error): boolean {
  if (error instanceof ReferenceError || error instanceof EvalError) return true;
  if (error instanceof RangeError) return !BINARY_BOUNDS_RANGE_ERROR.test(error.message);
  if (error instanceof TypeError) {
    return (
      !isFetchNetworkTypeError('TypeError', error.message) &&
      !USER_INPUT_TYPE_ERROR.test(error.message)
    );
  }
  return (
    error.name === 'CompileError' || error.name === 'LinkError' || error.name === 'RuntimeError'
  );
}

/** 沿 Error.cause 链查找被业务 try/catch 捕获的 JS 运行时或 WebView API 兼容性缺陷（如缺少 AbortSignal.any）。 */
export function findUnexpectedRuntimeError(cause: unknown): Error | undefined {
  let current: unknown = cause;
  for (let depth = 0; depth < 4 && current instanceof Error; depth += 1) {
    if (isRuntimeProgrammingError(current)) return current;
    current = current.cause;
  }
  return undefined;
}

export function observeCaughtRuntimeError(cause: unknown): void {
  if (!caughtRuntimeErrorObserver) return;
  try {
    const runtimeError = findUnexpectedRuntimeError(cause);
    if (runtimeError) caughtRuntimeErrorObserver(runtimeError);
  } catch {
    // 隔离上报异常，确保不影响宿主错误处理。
  }
}

export function errorMessage(cause: unknown): string {
  observeCaughtRuntimeError(cause);
  return formatErrorText(cause);
}
