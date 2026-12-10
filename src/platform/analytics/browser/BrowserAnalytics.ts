import type { AnalyticsPlatform } from '../common/analytics';
import type {
  AnalyticsEventName,
  AnalyticsEventPayload,
  AnalyticsEventValue,
} from '../common/analyticsEvents';
import {
  ANALYTICS_STORAGE_KEY,
  isAnalyticsEnabled,
  onDidChangeAnalyticsPreference,
} from './analyticsPreference';
import { activateBrowserErrorReporter } from './BrowserErrorReporter';
import {
  compileRouteTemplates,
  isSupportedWebAnalyticsLocation,
  matchRouteTemplate,
  type CompiledRoutes,
} from './routeTemplate';

const SCRIPT_URL = 'https://u.hamsterbase.com/script.js';
const SEND_URL = 'https://u.hamsterbase.com/api/send';
const WEBSITE_ID = 'd9329e00-0d2a-464c-b41c-fe27b5cccf35';
const BEFORE_SEND = 'hamsterbaseAnalyticsBeforeSend';
const MAX_PENDING_EVENTS = 20;

interface UmamiPayload {
  readonly url?: string;
  readonly referrer?: string;
}

interface UmamiClient {
  track(name: string, data?: Record<string, AnalyticsEventValue>): void;
}

type ActiveEventTracker = (
  name: AnalyticsEventName,
  data?: Record<string, AnalyticsEventValue>,
) => void;

let activeEventTracker: ActiveEventTracker | undefined;

function cleanEventData(
  data?: AnalyticsEventPayload,
): Record<string, AnalyticsEventValue> | undefined {
  if (!data) return undefined;
  const cleaned: Record<string, AnalyticsEventValue> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) cleaned[key] = value;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

/** 由 BrowserAnalyticsService 调用；仅在已启动的正式宿主会话中生效。 */
export function trackBrowserAnalyticsEvent(
  name: AnalyticsEventName,
  data?: AnalyticsEventPayload,
): void {
  activeEventTracker?.(name, cleanEventData(data));
}

/**
 * 通过 Umami 统计页面访问与去隐私化漏斗事件，单页路由切换由脚本监听 History API 自动上报。
 * 上报地址去掉查询参数和 hash，路由中的网页 ID 替换为参数名，资料内容不会离开本机。
 * 用户在设置中关闭统计后，每次上报前都会取消；关闭期间不加载脚本，重新开启时再加载。
 */
export class BrowserAnalytics {
  private readonly routes: CompiledRoutes;
  private readonly pendingEvents: Array<
    readonly [AnalyticsEventName, Record<string, AnalyticsEventValue> | undefined]
  > = [];
  private loaded = false;

  /**
   * @param platform 作为 Umami tag 上报，用于区分平台。
   * @param routes 带参数的路由模板，例如 `/mobile/read/:webpageId`。
   * @param version 桌面或移动原生宿主传入的应用版本号；未提供时（如网页版）省略 release 字段。
   */
  constructor(
    private readonly platform: AnalyticsPlatform,
    routes: readonly string[],
    private readonly version?: string,
  ) {
    this.routes = compileRouteTemplates(routes);
  }

  start(): void {
    if (!import.meta.env.PROD) return;
    if (this.platform === 'android' || this.platform === 'ios') {
      activateBrowserErrorReporter({
        platform: this.platform,
        routes: this.routes,
        version: this.version,
      });
      this.startNativeMobile();
      return;
    }
    if (this.platform === 'web' || this.platform === 'mobile-web') {
      if (!isSupportedWebAnalyticsLocation()) return;
    }
    activateBrowserErrorReporter({
      platform: this.platform,
      routes: this.routes,
      version: this.version,
    });
    const beforeSend = (_type: string, payload: UmamiPayload): UmamiPayload | undefined =>
      isAnalyticsEnabled()
        ? {
            ...payload,
            url: this.anonymize(payload.url),
            referrer: this.anonymize(payload.referrer),
          }
        : undefined;
    Object.assign(window, { [BEFORE_SEND]: beforeSend });
    activeEventTracker = (name, data) => this.trackWebEvent(name, data);
    window.addEventListener('pagehide', () => this.flushPendingViaFetch());
    onDidChangeAnalyticsPreference(() => {
      if (!isAnalyticsEnabled()) this.pendingEvents.length = 0;
      this.load();
    });
    // 其他窗口修改开关时同步加载脚本。
    window.addEventListener('storage', (event) => {
      if (event.key === ANALYTICS_STORAGE_KEY || event.key === null) {
        if (!isAnalyticsEnabled()) this.pendingEvents.length = 0;
        this.load();
      }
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
      this.sendApiEvent(path);
    };
    activeEventTracker = (name, data) => {
      if (!isAnalyticsEnabled() || navigator.doNotTrack === '1') return;
      this.sendApiEvent(this.routePath(location.pathname), name, data);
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

  private trackWebEvent(
    name: AnalyticsEventName,
    data?: Record<string, AnalyticsEventValue>,
  ): void {
    if (!isAnalyticsEnabled() || navigator.doNotTrack === '1') return;
    const client = (window as Window & { umami?: UmamiClient }).umami;
    if (client?.track) {
      if (data) client.track(name, data);
      else client.track(name);
      return;
    }
    if (this.pendingEvents.length < MAX_PENDING_EVENTS) {
      this.pendingEvents.push([name, data]);
    }
  }

  private flushPendingViaClient(): void {
    if (!isAnalyticsEnabled() || navigator.doNotTrack === '1') {
      this.pendingEvents.length = 0;
      return;
    }
    const client = (window as Window & { umami?: UmamiClient }).umami;
    if (!client?.track) return;
    while (this.pendingEvents.length > 0) {
      const [name, data] = this.pendingEvents.shift()!;
      if (data) client.track(name, data);
      else client.track(name);
    }
  }

  // 脚本尚未就绪时页面即刷新或卸载（如建库完成后重载），用 keepalive 直连兜底上报。
  private flushPendingViaFetch(): void {
    if (this.pendingEvents.length === 0) return;
    if (!isAnalyticsEnabled() || navigator.doNotTrack === '1') {
      this.pendingEvents.length = 0;
      return;
    }
    const path = this.routePath(location.pathname);
    while (this.pendingEvents.length > 0) {
      const [name, data] = this.pendingEvents.shift()!;
      this.sendApiEvent(path, name, data);
    }
  }

  private sendApiEvent(
    path: string,
    name?: AnalyticsEventName,
    data?: Record<string, AnalyticsEventValue>,
  ): void {
    void fetch(SEND_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
      body: JSON.stringify({
        type: 'event',
        payload: {
          website: WEBSITE_ID,
          hostname: location.hostname,
          url: path,
          tag: this.platform,
          language: navigator.language,
          screen: screen.width + 'x' + screen.height,
          ...(name ? { name } : {}),
          ...(data ? { data } : {}),
        },
      }),
    }).catch(() => undefined);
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
    script.addEventListener('load', () => this.flushPendingViaClient(), { once: true });
    document.head.append(script);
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
    return matchRouteTemplate(this.routes, pathname);
  }
}
