import {
  getActiveMobileTab,
  isMobileCollectionId,
  MOBILE_SETTINGS_ABOUT_PATH,
  MOBILE_SETTINGS_ACCOUNT_LOGIN_PATH,
  MOBILE_SETTINGS_ACCOUNT_PATH,
  MOBILE_SETTINGS_LIBRARY_NAME_PATH,
  MOBILE_SETTINGS_LIBRARY_PATH,
  MOBILE_SETTINGS_READING_PATH,
  MOBILE_SETUP_LEGACY_PATH,
  MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH,
  MOBILE_SETUP_NEW_LOCAL_PATH,
  MOBILE_SETUP_NEW_PATH,
  MOBILE_SETUP_NEW_S3_PATH,
  MOBILE_SETUP_PATH,
  MOBILE_EBOOKS_PATH,
  MOBILE_SETUP_RESTORE_GOOGLE_DRIVE_PATH,
  MOBILE_SETUP_RESTORE_PATH,
  MOBILE_SETUP_RESTORE_S3_PATH,
  MOBILE_TRANSLATION_CONNECTION_PATH,
  MOBILE_TRANSLATION_PATH,
  MOBILE_VIEW_NEW_PATH,
  parseMobileReaderWebpageId,
  parseMobileViewEditId,
  parseMobileViewId,
} from './mobileRoutes';

/** 移动端页面切换动画方向；'none' 用于底栏分区切换、搜索框原地展开及重定向等无需整页滑动的场景。 */
export type MobilePageTransition = 'push' | 'pop' | 'none';

export interface ResolveMobilePageTransitionInput {
  readonly fromPathname: string;
  readonly toPathname: string;
  readonly historyAction: string;
  readonly fromHistoryIndex?: number;
  readonly toHistoryIndex?: number;
  readonly hasRenderedPage: boolean;
}

const COLLECTION_PREFIX = '/mobile/collection/';

function normalizePathname(pathname: string): string {
  return pathname.replace(/\/+$/, '').toLowerCase() || '/';
}

function parseMobileCollectionPath(pathname: string): string | undefined {
  const normalized = pathname.replace(/\/+$/, '');
  if (!normalized.toLowerCase().startsWith(COLLECTION_PREFIX)) return undefined;
  const raw = normalized.slice(COLLECTION_PREFIX.length);
  if (!raw || raw.includes('/')) return undefined;
  try {
    return decodeURIComponent(raw).toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

export function getMobileRouteDepth(pathname: string): number | undefined {
  if (getActiveMobileTab(pathname) !== undefined) return 0;

  const path = normalizePathname(pathname);
  if (path === MOBILE_SETUP_PATH) return 0;
  if (path === MOBILE_EBOOKS_PATH) return 1;
  if (path.startsWith(MOBILE_EBOOKS_PATH + '/')) return 2;

  if (
    path === MOBILE_SETUP_NEW_PATH ||
    path === MOBILE_SETUP_RESTORE_PATH ||
    path === MOBILE_SETUP_LEGACY_PATH ||
    path === MOBILE_SETTINGS_ACCOUNT_PATH ||
    path === MOBILE_SETTINGS_LIBRARY_PATH ||
    path === MOBILE_SETTINGS_READING_PATH ||
    path === MOBILE_SETTINGS_ABOUT_PATH ||
    path === MOBILE_TRANSLATION_PATH
  ) {
    return 1;
  }

  const collectionId = parseMobileCollectionPath(pathname);
  if (isMobileCollectionId(collectionId)) return 1;
  if (path === MOBILE_VIEW_NEW_PATH || parseMobileViewId(pathname) !== undefined) return 1;

  if (
    path === MOBILE_SETUP_NEW_LOCAL_PATH ||
    path === MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH ||
    path === MOBILE_SETUP_NEW_S3_PATH ||
    path === MOBILE_SETUP_RESTORE_GOOGLE_DRIVE_PATH ||
    path === MOBILE_SETUP_RESTORE_S3_PATH ||
    path === MOBILE_SETTINGS_ACCOUNT_LOGIN_PATH ||
    path === MOBILE_SETTINGS_LIBRARY_NAME_PATH ||
    path === MOBILE_TRANSLATION_CONNECTION_PATH ||
    parseMobileViewEditId(pathname) !== undefined
  ) {
    return 2;
  }

  // 阅读器可从一级列表或集合二级页打开，层级高于集合页，直达后点返回也能按返回动画退出。
  if (parseMobileReaderWebpageId(pathname.replace(/\/+$/, '')) !== undefined) return 2;

  return undefined;
}

export function resolveMobilePageTransition({
  fromPathname,
  toPathname,
  historyAction,
  fromHistoryIndex,
  toHistoryIndex,
  hasRenderedPage,
}: ResolveMobilePageTransitionInput): MobilePageTransition {
  if (!hasRenderedPage) return 'none';
  if (normalizePathname(fromPathname) === normalizePathname(toPathname)) return 'none';
  if (
    getActiveMobileTab(fromPathname) !== undefined &&
    getActiveMobileTab(toPathname) !== undefined
  ) {
    return 'none';
  }

  const fromDepth = getMobileRouteDepth(fromPathname);
  const toDepth = getMobileRouteDepth(toPathname);
  if (fromDepth === undefined || toDepth === undefined) return 'none';

  if (historyAction === 'PUSH') return 'push';
  if (historyAction === 'POP') {
    if (
      typeof fromHistoryIndex === 'number' &&
      typeof toHistoryIndex === 'number' &&
      toHistoryIndex > fromHistoryIndex
    ) {
      return 'push';
    }
    return 'pop';
  }
  if (historyAction === 'REPLACE') {
    return toDepth < fromDepth ? 'pop' : 'none';
  }
  return 'none';
}
