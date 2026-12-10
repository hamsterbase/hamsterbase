import { getValidLocaleKey, type AppLocale } from '@/base/locales/common/locale';
import { formatErrorText } from '@/base/utils/error';

const startupErrorMessages: Record<AppLocale, { readonly title: string; readonly reload: string }> =
  {
    'en-US': { title: 'HamsterBase failed to start', reload: 'Reload' },
    'zh-CN': { title: 'HamsterBase 启动失败', reload: '重新加载' },
    'de-DE': { title: 'HamsterBase konnte nicht gestartet werden', reload: 'Neu laden' },
    'ja-JP': { title: 'HamsterBase の起動に失敗しました', reload: '再読み込み' },
  };

/** 启动失败页；此时本地化与应用 service 可能都不可用，文案按页面语言内置。 */
export function StartupError({ cause }: { readonly cause: unknown }) {
  const locale = getValidLocaleKey(document.documentElement.lang || navigator.language || 'en-US');
  const copy = startupErrorMessages[locale];
  return (
    <main
      className="grid min-h-screen place-items-center bg-canvas px-6 text-center text-ink"
      data-testid="startup-error"
    >
      <div>
        <h1 className="font-editorial text-2xl font-semibold">{copy.title}</h1>
        <p className="mt-3 max-w-lg font-ui text-sm text-muted">{formatErrorText(cause)}</p>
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
