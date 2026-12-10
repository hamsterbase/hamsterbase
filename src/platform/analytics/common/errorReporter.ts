export type FrontendErrorSource =
  | 'startup'
  | 'window_error'
  | 'unhandled_rejection'
  | 'react_caught'
  | 'react_uncaught'
  | 'caught_runtime';

export type FrontendErrorHandler = (
  cause: unknown,
  source: FrontendErrorSource,
  componentStack?: string,
) => void;

let activeErrorHandler: FrontendErrorHandler | undefined;

export function setFrontendErrorHandler(handler: FrontendErrorHandler | undefined): void {
  activeErrorHandler = handler;
}

export function reportFrontendError(
  cause: unknown,
  source: FrontendErrorSource,
  componentStack?: string,
): void {
  try {
    activeErrorHandler?.(cause, source, componentStack);
  } catch {
    // 隔离诊断异常。
  }
}
