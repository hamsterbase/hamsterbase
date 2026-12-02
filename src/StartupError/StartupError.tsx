import { errorMessage } from '@/base/utils/error';

/** 启动失败页；此时本地化与应用 service 可能都不可用，文案按页面语言内置。 */
export function StartupError({ cause }: { readonly cause: unknown }) {
  const english = document.documentElement.lang === 'en-US';
  return (
    <main
      className="grid min-h-screen place-items-center bg-canvas px-6 text-center text-ink"
      data-testid="startup-error"
    >
      <div>
        <h1 className="font-editorial text-2xl font-semibold">
          {english ? 'HamsterBase failed to start' : 'HamsterBase 启动失败'}
        </h1>
        <p className="mt-3 max-w-lg font-ui text-sm text-muted">{errorMessage(cause)}</p>
        <button
          className="mt-6 inline-flex min-h-10 items-center rounded-lg bg-ink px-5 font-ui text-sm text-surface"
          type="button"
          onClick={() => window.location.reload()}
        >
          {english ? 'Reload' : '重新加载'}
        </button>
      </div>
    </main>
  );
}
