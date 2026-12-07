import { localize } from '@/base/locales/nls';

export function isGoogleOAuthCallbackPath(): boolean {
  return window.location.pathname === '/oauth/google/callback';
}

/** 处理浏览器直接回调到前端 `/oauth/google/callback` 的兜底展示并尝试关闭弹窗。 */
export function renderGoogleOAuthCallbackPage(element: HTMLElement): void {
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  const title = localize(
    error ? 'googleDrive.callbackErrorTitle' : 'googleDrive.callbackSuccessTitle',
  );
  const description = error || localize('googleDrive.callbackSuccessBody');

  const wrapper = document.createElement('main');
  wrapper.className = 'flex min-h-screen items-center justify-center bg-canvas p-6 text-ink';
  const card = document.createElement('div');
  card.className =
    'flex max-w-sm flex-col gap-2 rounded-panel border border-line bg-panel p-6 text-center shadow-sm';
  const heading = document.createElement('h1');
  heading.className = 'm-0 font-ui text-base font-semibold';
  heading.textContent = title;
  const body = document.createElement('p');
  body.className = 'm-0 font-ui text-sm text-muted';
  body.textContent = description;
  card.append(heading, body);
  wrapper.append(card);
  element.replaceChildren(wrapper);

  if (!error) {
    try {
      window.close();
    } catch {
      // 非脚本打开的标签页保留完成提示。
    }
  }
}
