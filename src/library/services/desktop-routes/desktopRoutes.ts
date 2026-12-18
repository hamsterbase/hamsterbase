import type { BuiltinWebpageFilter, WebpageListScope } from '@hamsterbase/domain';
export const DESKTOP_SETTINGS_PATH = '/desktop/settings';
export const DESKTOP_SETTINGS_ACCOUNT_PATH = '/desktop/settings/account';
export const DESKTOP_SETTINGS_LANGUAGE_PATH = '/desktop/settings/language';
export const DESKTOP_SETTINGS_THEME_PATH = '/desktop/settings/theme';
export const DESKTOP_SETTINGS_PRIVACY_PATH = '/desktop/settings/privacy';
export const DESKTOP_SETTINGS_TRANSLATION_PATH = '/desktop/settings/translation';
export const DESKTOP_SETTINGS_DESKTOP_PATH = '/desktop/settings/desktop';
export const DESKTOP_SETTINGS_LIBRARY_PATH = '/desktop/settings/library';
export const DESKTOP_SETTINGS_IMPORT_PATH = '/desktop/settings/import';

export const DESKTOP_WEBPAGES_PATH = '/desktop/webpages';
export const DESKTOP_WEBPAGES_LIBRARY_PATH = '/desktop/webpages/library';
export const DESKTOP_WEBPAGE_ROUTE = '/desktop/webpages/library/:webpageId?';
export const DESKTOP_ANNOTATIONS_PATH = '/desktop/annotations';
export const DESKTOP_EBOOKS_PATH = '/desktop/ebooks';
export const DESKTOP_EBOOK_ROUTE = '/desktop/ebooks/:ebookId?';

export function desktopEbookPath(ebookId: string): string {
  return `${DESKTOP_EBOOKS_PATH}/${encodeURIComponent(ebookId)}`;
}

export type DesktopWebpageFilter = BuiltinWebpageFilter;
export type DesktopWebpageScope = WebpageListScope;
export function getDesktopWebpageScope(search: string): DesktopWebpageScope {
  const viewId = new URLSearchParams(search).get('view');
  return viewId
    ? { kind: 'view', viewId }
    : { kind: 'builtin', filter: getDesktopWebpageFilter(search) };
}
function scopeSearch(scope: DesktopWebpageScope | DesktopWebpageFilter): string {
  if (typeof scope !== 'string' && scope.kind === 'view')
    return '?view=' + encodeURIComponent(scope.viewId);
  const filter = typeof scope === 'string' ? scope : scope.filter;
  return filter === 'all' ? '' : '?filter=' + filter;
}
export function getDesktopWebpageFilter(search: string): DesktopWebpageFilter {
  const filter = new URLSearchParams(search).get('filter');
  return filter === 'unread' || filter === 'favorites' ? filter : 'all';
}

export function desktopWebpageListPath(
  filter: DesktopWebpageScope | DesktopWebpageFilter = 'all',
): string {
  return `${DESKTOP_WEBPAGES_LIBRARY_PATH}${scopeSearch(filter)}`;
}

export function desktopWebpagePath(
  webpageId: string,
  filter: DesktopWebpageScope | DesktopWebpageFilter = 'all',
): string {
  return `${DESKTOP_WEBPAGES_LIBRARY_PATH}/${encodeURIComponent(webpageId)}${scopeSearch(filter)}`;
}
