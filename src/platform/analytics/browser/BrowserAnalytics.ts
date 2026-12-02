import type { AnalyticsPlatform } from '../common/analytics';
import {
  ANALYTICS_STORAGE_KEY,
  isAnalyticsEnabled,
  onDidChangeAnalyticsPreference,
} from './analyticsPreference';

const SCRIPT_URL = 'https://u.hamsterbase.com/script.js';
const WEBSITE_ID = 'd9329e00-0d2a-464c-b41c-fe27b5cccf35';
const BEFORE_SEND = 'hamsterbaseAnalyticsBeforeSend';
/** 本机、IP 地址和 .local 主机上的预览与测试不上报。 */
const LOCAL_HOSTNAME = /^(localhost|[\d.]+|\[[\da-f:.]+\])$|\.(local|localhost)$/i;

interface UmamiPayload {
  readonly url?: string;
  readonly referrer?: string;
}

/**
 * 通过 Umami 统计页面访问，单页路由切换由脚本监听 History API 自动上报。
 * 上报地址去掉查询参数和 hash，路由中的网页 ID 替换为参数名，资料内容不会离开本机。
 * 用户在设置中关闭统计后，每次上报前都会取消；关闭期间不加载脚本，重新开启时再加载。
 */
export class BrowserAnalytics {
  private readonly routes: readonly (readonly string[])[];
  private loaded = false;

  /**
   * @param platform 作为 Umami tag 上报，用于区分平台。
   * @param routes 带参数的路由模板，例如 `/mobile/read/:webpageId`。
   */
  constructor(
    private readonly platform: AnalyticsPlatform,
    routes: readonly string[],
  ) {
    this.routes = routes.map((route) => route.split('/').map((part) => part.replace(/\?$/, '')));
  }

  start(): void {
    if (!import.meta.env.PROD) return;
    if (this.platform === 'android' || this.platform === 'ios') {
      this.startNativeMobile();
      return;
    }
    if (this.isLocalPreview()) return;
    const beforeSend = (_type: string, payload: UmamiPayload): UmamiPayload | undefined =>
      isAnalyticsEnabled()
        ? {
            ...payload,
            url: this.anonymize(payload.url),
            referrer: this.anonymize(payload.referrer),
          }
        : undefined;
    Object.assign(window, { [BEFORE_SEND]: beforeSend });
    onDidChangeAnalyticsPreference(() => this.load());
    // 其他窗口修改开关时同步加载脚本。
    window.addEventListener('storage', (event) => {
      if (event.key === ANALYTICS_STORAGE_KEY || event.key === null) this.load();
    });
    this.load();
  }

  // 原生桥页面仅执行随应用打包的代码。Umami 接收去标识的路由，首屏及导航各上报一次。
  private startNativeMobile(): void {
    let previous: string | undefined;
    const track = () => {
      if (!isAnalyticsEnabled() || navigator.doNotTrack === '1') {
        previous = undefined;
        return;
      }
      const path = this.routePath(location.pathname);
      if (path === previous) return;
      previous = path;
      void fetch('https://u.hamsterbase.com/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        body: JSON.stringify({
          type: 'event',
          payload: {
            website: WEBSITE_ID,
            hostname: location.hostname,
            url: path,
            tag: this.platform,
            language: navigator.language,
            screen: screen.width + 'x' + screen.height,
          },
        }),
      }).catch(() => undefined);
    };
    onDidChangeAnalyticsPreference(track);
    if (window.navigation) {
      window.navigation.addEventListener('currententrychange', track);
    } else {
      // 较早的 WebKit 只在前进、后退时派发 popstate。
      for (const method of ['pushState', 'replaceState'] as const) {
        const original = history[method].bind(history);
        history[method] = (...args) => {
          original(...args);
          track();
        };
      }
      window.addEventListener('popstate', track);
    }
    track();
  }

  private load(): void {
    if (this.loaded || !isAnalyticsEnabled()) return;
    this.loaded = true;
    const script = document.createElement('script');
    script.defer = true;
    script.src = SCRIPT_URL;
    Object.assign(script.dataset, {
      websiteId: WEBSITE_ID,
      tag: this.platform,
      beforeSend: BEFORE_SEND,
      excludeSearch: 'true',
      excludeHash: 'true',
      doNotTrack: 'true',
    });
    document.head.append(script);
  }

  private isLocalPreview(): boolean {
    const { protocol, hostname } = window.location;
    return (protocol === 'http:' || protocol === 'https:') && LOCAL_HOSTNAME.test(hostname);
  }

  private anonymize(value: string | undefined): string | undefined {
    if (!value) return value;
    try {
      const url = new URL(value, window.location.href);
      if (url.origin !== window.location.origin) return value;
      url.pathname = this.routePath(url.pathname);
      return url.toString();
    } catch {
      return value;
    }
  }

  private routePath(pathname: string): string {
    const segments = pathname.replace(/(.)\/+$/, '$1').split('/');
    const route = this.routes.find(
      (parts) =>
        parts.length === segments.length &&
        parts.every((part, index) => part.startsWith(':') || part === segments[index]),
    );
    return route ? route.join('/') : pathname;
  }
}
