import { Component, type ReactNode } from 'react';
import { getValidLocaleKey, type AppLocale } from '@/base/locales/common/locale';
import { formatErrorText } from '@/base/utils/error';

const fallbackCopy: Record<AppLocale, { readonly title: string; readonly reload: string }> = {
  'en-US': { title: 'Something went wrong', reload: 'Reload' },
  'zh-CN': { title: '页面出现意外错误', reload: '重新加载' },
  'de-DE': { title: 'Ein unerwarteter Fehler ist aufgetreten', reload: 'Neu laden' },
  'ja-JP': { title: '予期しないエラーが発生しました', reload: '再読み込み' },
};

interface RootErrorBoundaryProps {
  readonly children: ReactNode;
}

interface RootErrorBoundaryState {
  readonly hasError: boolean;
  readonly cause?: unknown;
}

export class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
  override state: RootErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(cause: unknown): RootErrorBoundaryState {
    return { hasError: true, cause };
  }

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    const locale = getValidLocaleKey(
      document.documentElement.lang || navigator.language || 'en-US',
    );
    const copy = fallbackCopy[locale];
    return (
      <main
        className="grid min-h-screen place-items-center bg-canvas px-6 text-center text-ink"
        data-testid="root-error-boundary"
      >
        <div>
          <h1 className="font-editorial text-2xl font-semibold">{copy.title}</h1>
          <p className="mt-3 max-w-lg font-ui text-sm text-muted">
            {formatErrorText(this.state.cause)}
          </p>
          <button
            className="mt-6 inline-flex min-h-10 items-center rounded-lg bg-ink px-5 font-ui text-sm text-surface"
            type="button"
            onClick={() => window.location.reload()}
          >
            {copy.reload}
          </button>
        </div>
      </main>
    );
  }
}
