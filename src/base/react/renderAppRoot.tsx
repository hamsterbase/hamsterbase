import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { RootErrorBoundary } from './RootErrorBoundary/RootErrorBoundary';

export type ReactRootErrorReporter = (
  cause: unknown,
  source: 'react_caught' | 'react_uncaught',
  componentStack?: string,
) => void;

export function renderAppRoot(
  element: HTMLElement,
  children: ReactNode,
  onError?: ReactRootErrorReporter,
): void {
  createRoot(element, {
    // React 19 自定义错误回调后不再默认输出控制台错误，保留 console.error 供本地调试与测试断言。
    onCaughtError(error, errorInfo) {
      console.error(error);
      onError?.(error, 'react_caught', errorInfo.componentStack ?? undefined);
    },
    onUncaughtError(error, errorInfo) {
      console.error(error);
      onError?.(error, 'react_uncaught', errorInfo.componentStack ?? undefined);
    },
  }).render(<RootErrorBoundary>{children}</RootErrorBoundary>);
}
