export const MOBILE_ROOT_PATH = '/mobile';

export const MOBILE_SETUP_PATH = '/mobile/setup';
export const MOBILE_SETUP_NEW_PATH = '/mobile/setup/new';
export const MOBILE_SETUP_RESTORE_PATH = '/mobile/setup/restore';
export const MOBILE_SETUP_LEGACY_PATH = '/mobile/setup/legacy';

export const MOBILE_INBOX_PATH = '/mobile/inbox';
export const MOBILE_LIBRARY_PATH = '/mobile/library';
export const MOBILE_SEARCH_PATH = '/mobile/search';
export const MOBILE_COLLECTION_ROUTE = '/mobile/collection/:collectionId';
export const MOBILE_READER_ROUTE = '/mobile/read/:webpageId';
export const MOBILE_SETTINGS_PATH = '/mobile/settings';
export const MOBILE_SETTINGS_ACCOUNT_PATH = '/mobile/settings/account';
export const MOBILE_SETTINGS_ACCOUNT_LOGIN_PATH = '/mobile/settings/account/login';
export const MOBILE_SETTINGS_LIBRARY_PATH = '/mobile/settings/library';
export const MOBILE_SETTINGS_IMPORT_PATH = '/mobile/settings/import';
export const MOBILE_SETTINGS_ABOUT_PATH = '/mobile/settings/about';
export const MOBILE_TRANSLATION_PATH = '/mobile/settings/translation';
export const MOBILE_TRANSLATION_CONNECTION_PATH = '/mobile/settings/translation/connection';

export type MobileTabId = 'inbox' | 'library' | 'settings' | 'search';

/** 搜索页把关键词保存在 URL 的该参数中，从阅读器返回时据此恢复结果。 */
export const MOBILE_SEARCH_QUERY_PARAM = 'q';
export type MobileCollectionId = 'all' | 'favorites';

export interface MobileReaderLocationState {
  readonly backTo?: string;
  readonly openSource?: 'auto';
}

export function isMobileCollectionId(value: string | undefined): value is MobileCollectionId {
  return value === 'all' || value === 'favorites';
}

export function mobileCollectionPath(collectionId: MobileCollectionId): string {
  return `/mobile/collection/${collectionId}`;
}

export function mobileSearchPath(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) return MOBILE_SEARCH_PATH;
  return `${MOBILE_SEARCH_PATH}?${new URLSearchParams({ [MOBILE_SEARCH_QUERY_PARAM]: query })}`;
}

export function mobileReaderPath(webpageId: string): string {
  return `/mobile/read/${encodeURIComponent(webpageId)}`;
}

export function parseMobileReaderWebpageId(pathname: string): string | undefined {
  const prefix = '/mobile/read/';
  if (!pathname.startsWith(prefix)) return undefined;
  const raw = pathname.slice(prefix.length);
  if (!raw || raw.includes('/')) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function getActiveMobileTab(pathname: string): MobileTabId | undefined {
  if (pathname === MOBILE_INBOX_PATH) return 'inbox';
  if (pathname === MOBILE_LIBRARY_PATH) return 'library';
  if (pathname === MOBILE_SETTINGS_PATH) return 'settings';
  if (pathname === MOBILE_SEARCH_PATH) return 'search';
  return undefined;
}
