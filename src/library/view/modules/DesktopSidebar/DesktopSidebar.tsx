import { SmartViewNavigation } from './components/SmartViewNavigation/SmartViewNavigation';
import { IconButton, Menu } from '@hamsterbase-modules/ui';
import type { ReactNode } from 'react';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { useMenu } from '@/library/view/shared/hooks/useMenu';
import { Link, useLinkClickHandler, useLocation } from 'react-router';
import {
  DESKTOP_ANNOTATIONS_PATH,
  DESKTOP_EBOOKS_PATH,
  DESKTOP_WEBPAGES_PATH,
  DESKTOP_SETTINGS_THEME_PATH,
  desktopWebpageListPath,
  getDesktopWebpageScope,
} from '@/library/services/desktop-routes/desktopRoutes';
import { IAnnotationSummaryService } from '@/library/services/annotation-summary/annotationSummaryService';
import { localize } from '@/base/locales/nls';
import {
  BookOpen,
  ChevronDown,
  LibraryBig,
  Files,
  Highlighter,
  Inbox,
  Search,
  Star,
  Upload,
} from 'lucide-react';
import { IKeybindingService } from '@hamsterbase/foundation/keybinding';
import { IEbookService } from '@/services/ebook/common/ebookService';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { TOGGLE_SEARCH_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import { useDesktopUploadDialog } from '@/library/view/overlays/DesktopUploadDialog/useDesktopUploadDialog';
import { useDesktopSearchDialog } from '@/library/view/overlays/DesktopSearchDialog/useDesktopSearchDialog';
import { useWebpageState } from '@/library/view/shared/hooks/useWebpageState';
import { useLibraryState } from '@/library/view/shared/hooks/useLibraryState';
import { cx } from '@/base/styles/cx';
import { primarySidebarStyles } from '@/library/view/modules/DesktopSidebar/styles/primarySidebarStyles';
import { sidebarStyles } from '@/library/view/modules/DesktopSidebar/styles/sidebarStyles';
import { menuStyles } from '@/library/view/shared/styles/menuStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';

/** 主导航模块：资料库菜单、搜索、上传与筛选入口，底部为同步状态。 */
export function DesktopSidebar({
  syncButton,
  footer,
}: {
  syncButton: ReactNode;
  footer?: ReactNode;
}) {
  const { webpageState } = useWebpageState();
  const { libraryState } = useLibraryState();
  const annotationSummary = useService(IAnnotationSummaryService);
  useWatchEvent(annotationSummary.onDidChange);
  const ebooks = useService(IEbookService);
  useWatchEvent(ebooks.onDidChange);
  const libraryName = libraryState.current?.name || localize('library.title');
  const location = useLocation();
  const inEbooks = ebooks.available && location.pathname.startsWith(DESKTOP_EBOOKS_PATH);
  const openUploadDialog = useDesktopUploadDialog(inEbooks ? 'ebook' : undefined);
  const openSearchDialog = useDesktopSearchDialog();
  const searchShortcut = useService(IKeybindingService)
    .lookupKeybinding(TOGGLE_SEARCH_COMMAND_ID)
    ?.getLabel();
  const searchLabel = localize('search.title');
  const openSettings = useLinkClickHandler<HTMLAnchorElement>(DESKTOP_SETTINGS_THEME_PATH, {
    state: { returnTo: `${location.pathname}${location.search}${location.hash}` },
  });
  const libraryMenu = useMenu(desktopMenus.library, { openSettings });
  const scope = getDesktopWebpageScope(location.search);
  const filter = scope.kind === 'builtin' ? scope.filter : undefined;
  const inWebpages = location.pathname.startsWith(DESKTOP_WEBPAGES_PATH);
  const inAnnotations = location.pathname.startsWith(DESKTOP_ANNOTATIONS_PATH);
  const ebookState = ebooks.getState();
  const annotationCount = annotationSummary.state.loaded
    ? annotationSummary.state.totalCount
    : undefined;
  const filters = [
    { id: 'all', label: 'library.allPages', icon: Files, count: webpageState.items.length },
    {
      id: 'unread',
      label: 'library.unread',
      icon: Inbox,
      count: undefined,
    },
    {
      id: 'favorites',
      label: 'library.favorites',
      icon: Star,
      count: webpageState.items.filter((item) => item.isFavorite).length,
    },
  ] as const;
  return (
    <div className={primarySidebarStyles.ResizableInner}>
      <div className={primarySidebarStyles.Import}>
        <Menu aria-label={libraryName} className={menuStyles.Library} items={libraryMenu}>
          <button
            type="button"
            data-testid="desktop-library-menu"
            className={primarySidebarStyles.LibraryMenuTrigger}
            title={libraryName}
          >
            <LibraryBig
              aria-hidden
              className={primarySidebarStyles.LibraryIcon}
              strokeWidth={1.5}
            />
            <span className={primarySidebarStyles.LibraryName}>{libraryName}</span>
            <ChevronDown
              aria-hidden
              className={primarySidebarStyles.LibraryChevron}
              strokeWidth={2}
            />
          </button>
        </Menu>
        <div className={primarySidebarStyles.HeaderActions}>
          <IconButton
            variant="ghost"
            aria-label={searchLabel}
            title={searchShortcut ? `${searchLabel} ${searchShortcut}` : searchLabel}
            data-testid={desktopTestIds.searchOpen}
            // 搜索在 click 时记录原焦点，不能让按钮先抢走它。
            onMouseDown={(event) => {
              if (event.button === 0) event.preventDefault();
            }}
            onClick={openSearchDialog}
          >
            <Search aria-hidden size={14} strokeWidth={1.5} />
          </IconButton>
          <button
            type="button"
            className={primarySidebarStyles.HeaderButton}
            aria-label={localize('library.upload')}
            title={localize('library.upload')}
            data-testid={desktopTestIds.uploadOpen}
            onClick={openUploadDialog}
          >
            <Upload aria-hidden size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>
      <nav className={primarySidebarStyles.Navigation}>
        {filters.map((item) => (
          <Link
            key={item.id}
            to={desktopWebpageListPath(item.id)}
            aria-current={inWebpages && filter === item.id ? 'page' : undefined}
            data-testid={item.id === 'all' ? desktopTestIds.sidebarWebpages : undefined}
            className={cx(
              sidebarStyles.NavItem,
              inWebpages && filter === item.id
                ? sidebarStyles.NavItemActive
                : sidebarStyles.NavItemRest,
            )}
          >
            <item.icon aria-hidden size={16} strokeWidth={1.5} />
            <span className={sidebarStyles.NavLabel}>{localize(item.label)}</span>
            {item.count !== undefined && (
              <span className={sidebarStyles.NavCount}>{item.count}</span>
            )}
          </Link>
        ))}
        <Link
          to={DESKTOP_ANNOTATIONS_PATH}
          aria-current={inAnnotations ? 'page' : undefined}
          data-testid={desktopTestIds.sidebarAnnotations}
          className={cx(
            sidebarStyles.NavItem,
            inAnnotations ? sidebarStyles.NavItemActive : sidebarStyles.NavItemRest,
          )}
        >
          <Highlighter aria-hidden size={16} strokeWidth={1.5} />
          <span className={sidebarStyles.NavLabel}>{localize('library.annotations')}</span>
          {annotationCount !== undefined && (
            <span className={sidebarStyles.NavCount}>{annotationCount}</span>
          )}
        </Link>
        {ebooks.available && (
          <Link
            to={DESKTOP_EBOOKS_PATH}
            aria-current={inEbooks ? 'page' : undefined}
            data-testid="desktop-sidebar-ebooks"
            className={cx(
              sidebarStyles.NavItem,
              inEbooks ? sidebarStyles.NavItemActive : sidebarStyles.NavItemRest,
            )}
          >
            <BookOpen aria-hidden size={16} strokeWidth={1.5} />
            <span className={sidebarStyles.NavLabel}>{localize('ebook.title')}</span>
            {ebookState.phase === 'ready' && (
              <span className={sidebarStyles.NavCount}>{ebookState.items.length}</span>
            )}
          </Link>
        )}
        <SmartViewNavigation />
      </nav>
      {footer}
      {syncButton}
    </div>
  );
}
