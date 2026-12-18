export const MOBILE_SETUP_PATH = '/mobile/setup';
export const MOBILE_SETUP_NEW_PATH = '/mobile/setup/new';
export const MOBILE_SETUP_NEW_LOCAL_PATH = '/mobile/setup/new/local';
export const MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH = '/mobile/setup/new/google-drive';
export const MOBILE_SETUP_NEW_S3_PATH = '/mobile/setup/new/s3';
export const MOBILE_SETUP_RESTORE_PATH = '/mobile/setup/restore';
export const MOBILE_SETUP_RESTORE_GOOGLE_DRIVE_PATH = '/mobile/setup/restore/google-drive';
export const MOBILE_SETUP_RESTORE_S3_PATH = '/mobile/setup/restore/s3';
export const MOBILE_SETUP_LEGACY_PATH = '/mobile/setup/legacy';

export const MOBILE_INBOX_PATH = '/mobile/inbox';
export const MOBILE_LIBRARY_PATH = '/mobile/library';
export const MOBILE_SEARCH_PATH = '/mobile/search';
export const MOBILE_COLLECTION_ROUTE = '/mobile/collection/:collectionId';
export const MOBILE_VIEW_NEW_PATH = '/mobile/views/new';
export const MOBILE_VIEW_ROUTE = '/mobile/view/:viewId';
export const MOBILE_VIEW_EDIT_ROUTE = '/mobile/view/:viewId/edit';
export const MOBILE_EBOOKS_PATH = '/mobile/ebooks';
export const MOBILE_EBOOK_ROUTE = '/mobile/ebooks/:ebookId';

export function mobileEbookPath(id: string): string {
  return MOBILE_EBOOKS_PATH + '/' + encodeURIComponent(id);
}

export const MOBILE_READER_ROUTE = '/mobile/read/:webpageId';
export const MOBILE_SETTINGS_PATH = '/mobile/settings';
export const MOBILE_SETTINGS_ACCOUNT_PATH = '/mobile/settings/account';
export const MOBILE_SETTINGS_ACCOUNT_LOGIN_PATH = '/mobile/settings/account/login';
export const MOBILE_SETTINGS_LIBRARY_PATH = '/mobile/settings/library';
export const MOBILE_SETTINGS_LIBRARY_NAME_PATH = '/mobile/settings/library/name';
export const MOBILE_SETTINGS_READING_PATH = '/mobile/settings/reading';
export const MOBILE_SETTINGS_ABOUT_PATH = '/mobile/settings/about';
export const MOBILE_TRANSLATION_PATH = '/mobile/settings/translation';
export const MOBILE_TRANSLATION_CONNECTION_PATH = '/mobile/settings/translation/connection';

export type MobileTabId = 'inbox' | 'library' | 'settings' | 'search';
/** 底部导航胶囊中的分区，不含右侧独立的搜索入口。 */
export type MobileHomeTabId = Exclude<MobileTabId, 'search'>;
const MOBILE_HOME_TABS: readonly string[] = [
  'inbox',
  'library',
  'settings',
] satisfies readonly MobileHomeTabId[];

/** 搜索页的路由状态：记录进入搜索前所在的分区，刷新后底栏仍能返回该分区。 */
export interface MobileSearchLocationState {
  readonly homeTab: MobileHomeTabId;
  /** 是否由一级分区点击底栏搜索入口压栈进入；为真时点回原分区可直接回退历史并恢复滚动位置。 */
  readonly fromHomeEntry?: boolean;
}

/** 从搜索页的路由状态读取来源分区，缺失或无法识别时回到待读。 */
export function readMobileSearchHomeTab(state: unknown): MobileHomeTabId {
  const homeTab = (state as Partial<MobileSearchLocationState> | null | undefined)?.homeTab;
  return typeof homeTab === 'string' && MOBILE_HOME_TABS.includes(homeTab)
    ? (homeTab as MobileHomeTabId)
    : 'inbox';
}

/** 判断搜索页是否由底栏从一级分区压栈进入且当前可安全执行后退。 */
export function canPopMobileSearchHome(state: unknown): boolean {
  return (
    (state as Partial<MobileSearchLocationState> | null | undefined)?.fromHomeEntry === true &&
    typeof window !== 'undefined' &&
    typeof window.history.state?.idx === 'number' &&
    window.history.state.idx > 0
  );
}

/** 搜索页把关键词保存在 URL 的该参数中，从阅读器返回时据此恢复结果。 */
export const MOBILE_SEARCH_QUERY_PARAM = 'q';
export type MobileCollectionId = 'all' | 'favorites';

export interface MobileReaderLocationState {
  readonly backTo?: string;
  readonly openSource?: 'auto';
}

export interface MobileViewEditLocationState {
  readonly fromViewPage?: boolean;
}

export function isMobileCollectionId(value: string | undefined): value is MobileCollectionId {
  return value === 'all' || value === 'favorites';
}

export function mobileCollectionPath(collectionId: MobileCollectionId): string {
  return `/mobile/collection/${collectionId}`;
}

export function mobileViewPath(viewId: string): string {
  return `/mobile/view/${encodeURIComponent(viewId)}`;
}

export function mobileViewEditPath(viewId: string): string {
  return `/mobile/view/${encodeURIComponent(viewId)}/edit`;
}

export function parseMobileViewId(pathname: string): string | undefined {
  const prefix = '/mobile/view/';
  const normalized = pathname.replace(/\/+$/, '');
  if (!normalized.toLowerCase().startsWith(prefix)) return undefined;
  const raw = normalized.slice(prefix.length);
  if (!raw || raw.includes('/')) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function parseMobileViewEditId(pathname: string): string | undefined {
  const prefix = '/mobile/view/';
  const suffix = '/edit';
  const normalized = pathname.replace(/\/+$/, '');
  const lower = normalized.toLowerCase();
  if (!lower.startsWith(prefix) || !lower.endsWith(suffix)) return undefined;
  const raw = normalized.slice(prefix.length, normalized.length - suffix.length);
  if (!raw || raw.includes('/')) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 搜索页地址的查询部分，关键词为空时不带参数。 */
export function mobileSearchQuery(query: string): string {
  if (!query.trim()) return '';
  return `?${new URLSearchParams({ [MOBILE_SEARCH_QUERY_PARAM]: query })}`;
}

export function mobileSearchPath(query: string): string {
  return MOBILE_SEARCH_PATH + mobileSearchQuery(query);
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
  // 与 React Router 默认的路由匹配一致：忽略结尾的斜杠，不区分大小写。
  const path = pathname.replace(/\/+$/, '').toLowerCase();
  if (path === MOBILE_INBOX_PATH) return 'inbox';
  if (path === MOBILE_LIBRARY_PATH) return 'library';
  if (path === MOBILE_SETTINGS_PATH) return 'settings';
  if (path === MOBILE_SEARCH_PATH) return 'search';
  return undefined;
}
