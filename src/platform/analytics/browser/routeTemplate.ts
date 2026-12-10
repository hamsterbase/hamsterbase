/** 本机、IP 地址和 .local 主机上的预览与测试不上报。 */
const LOCAL_HOSTNAME = /^(localhost|[\d.]+|\[[\da-f:.]+\])$|\.(local|localhost)$/i;

const KNOWN_STATIC_ROUTES = new Set([
  '/',
  '/index.html',
  '/mobile',
  '/oauth/google/callback',
  '/desktop/setup',
  '/desktop/setup/new',
  '/desktop/setup/new/s3',
  '/desktop/setup/new/google-drive',
  '/desktop/setup/restore',
  '/desktop/setup/restore/s3',
  '/desktop/setup/restore/google-drive',
  '/desktop/webpages',
  '/desktop/webpages/library',
  '/desktop/annotations',
  '/desktop/settings',
  '/desktop/settings/account',
  '/desktop/settings/language',
  '/desktop/settings/theme',
  '/desktop/settings/privacy',
  '/desktop/settings/translation',
  '/desktop/settings/desktop',
  '/desktop/settings/library',
  '/desktop/settings/import',
  '/mobile/setup',
  '/mobile/setup/new',
  '/mobile/setup/new/local',
  '/mobile/setup/new/google-drive',
  '/mobile/setup/new/s3',
  '/mobile/setup/restore',
  '/mobile/setup/restore/google-drive',
  '/mobile/setup/restore/s3',
  '/mobile/setup/legacy',
  '/mobile/inbox',
  '/mobile/library',
  '/mobile/views/new',
  '/mobile/search',
  '/mobile/settings',
  '/mobile/settings/account',
  '/mobile/settings/account/login',
  '/mobile/settings/library',
  '/mobile/settings/library/name',
  '/mobile/settings/reading',
  '/mobile/settings/import',
  '/mobile/settings/about',
  '/mobile/settings/translation',
  '/mobile/settings/translation/connection',
]);

export type CompiledRoutes = readonly (readonly string[])[];

export function compileRouteTemplates(routes: readonly string[]): CompiledRoutes {
  return routes.map((route) => route.split('/').map((part) => part.replace(/\?$/, '')));
}

const KNOWN_PARAMETERIZED_ROUTES = compileRouteTemplates([
  '/desktop/webpages/library/:webpageId',
  '/mobile/read/:webpageId',
  '/mobile/collection/:collectionId',
  '/mobile/view/:viewId',
  '/mobile/view/:viewId/edit',
]);

function findMatchingTemplate(
  routes: CompiledRoutes,
  segments: readonly string[],
): string | undefined {
  const route = routes.find(
    (parts) =>
      parts.length === segments.length &&
      parts.every(
        (part, index) =>
          part.startsWith(':') || part.toLowerCase() === (segments[index] ?? '').toLowerCase(),
      ),
  );
  return route ? route.join('/') : undefined;
}

export function matchRouteTemplate(routes: CompiledRoutes, pathname: string): string {
  const normalized = pathname.replace(/(.)\/+$/, '$1') || '/';
  const segments = normalized.split('/');
  return findMatchingTemplate(routes, segments) ?? normalized;
}

/** 错误上报严格限制在已知静态路径或已知参数模板，未知路径降级为固定占位符，防止泄漏文档 ID 或深链参数。 */
export function anonymizeErrorRoute(routes: CompiledRoutes, pathname: string): string {
  const normalized = (pathname.replace(/(.)\/+$/, '$1') || '/').toLowerCase();
  if (KNOWN_STATIC_ROUTES.has(normalized)) return normalized;
  const segments = (pathname.replace(/(.)\/+$/, '$1') || '/').split('/');
  return (
    findMatchingTemplate(routes, segments) ??
    findMatchingTemplate(KNOWN_PARAMETERIZED_ROUTES, segments) ??
    '/<unmatched>'
  );
}

export function isLocalPreviewLocation(location: Location = window.location): boolean {
  const { protocol, hostname } = location;
  return (protocol === 'http:' || protocol === 'https:') && LOCAL_HOSTNAME.test(hostname);
}

/** 普通网页版仅在公开 HTTP(S) 来源下启用，拒绝 capacitor:// 等自定义协议在原生桥异常时误回退为网页版。 */
export function isSupportedWebAnalyticsLocation(location: Location = window.location): boolean {
  const { protocol } = location;
  return (protocol === 'http:' || protocol === 'https:') && !isLocalPreviewLocation(location);
}

export function isMobileWebEntry(
  pathname: string = window.location.pathname,
  userAgent: string = navigator.userAgent,
): boolean {
  if (pathname === '/mobile' || pathname.startsWith('/mobile/')) return true;
  if (pathname !== '/') return false;
  return (
    !/ipad/i.test(userAgent) &&
    /android|iphone|ipod|mobile|webos|blackberry|iemobile|opera mini/i.test(userAgent)
  );
}
