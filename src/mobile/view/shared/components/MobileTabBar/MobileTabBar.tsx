import { BottomNav } from '@hamsterbase/ui/mobile';
import { Inbox, Library, Search, Settings } from 'lucide-react';
import { Link } from 'react-router';
import { localize, type MessageKey } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ILibraryService } from '@/services/library/common/libraryService';
import {
  MOBILE_INBOX_PATH,
  MOBILE_LIBRARY_PATH,
  MOBILE_SEARCH_PATH,
  MOBILE_SETTINGS_PATH,
  type MobileTabId,
} from '@/mobile/services/routes/mobileRoutes';

const classNames = {
  Root: 'm-tabbar',
  Surface: '',
  Reveal: '',
  Expanded: '',
  Clip: '',
  Row: 'm-tab-row',
  Indicator: 'm-tab-indicator',
  Item: 'm-tab',
  Icon: 'm-tab-icon',
};

const TABS: readonly {
  readonly id: Exclude<MobileTabId, 'search'>;
  readonly to: string;
  readonly labelKey: MessageKey;
  readonly testId: string;
  readonly icon: typeof Inbox;
}[] = [
  {
    id: 'inbox',
    to: MOBILE_INBOX_PATH,
    labelKey: 'mobile.tabInbox',
    testId: 'mobile-tab-inbox',
    icon: Inbox,
  },
  {
    id: 'library',
    to: MOBILE_LIBRARY_PATH,
    labelKey: 'mobile.tabLibrary',
    testId: 'mobile-tab-library',
    icon: Library,
  },
  {
    id: 'settings',
    to: MOBILE_SETTINGS_PATH,
    labelKey: 'settings.title',
    testId: 'mobile-settings-trigger',
    icon: Settings,
  },
];

export interface MobileTabBarProps {
  readonly current: MobileTabId;
}

/** 底部悬浮导航栏：左侧为待读/资料库/设置纯图标胶囊，右侧为独立的圆形搜索入口。 */
export function MobileTabBar({ current }: MobileTabBarProps) {
  const libraryService = useService(ILibraryService);
  useWatchEvent(libraryService.onDidChange);

  const hasSyncError = libraryService.getState().syncStatus === 'error';
  const searchActive = current === 'search';

  return (
    <div className="m-tabbar-dock" data-testid="mobile-tabbar">
      <BottomNav
        aria-label={localize('mobile.nav')}
        current={current}
        maxVisibleItems={3}
        classNames={classNames}
        renderLink={({ href, ...props }) => <Link {...props} to={href} />}
        items={TABS.map(({ id, to, labelKey, testId, icon: Icon }) => ({
          id,
          href: to,
          label: localize(labelKey),
          'data-testid': testId,
          icon: (
            <>
              <Icon aria-hidden size={18} strokeWidth={id === current ? 2 : 1.65} />
              {id === 'settings' && hasSyncError ? (
                <span className="m-tab-status-dot is-danger" aria-hidden />
              ) : null}
            </>
          ),
        }))}
      />

      <Link
        to={MOBILE_SEARCH_PATH}
        aria-current={searchActive ? 'page' : undefined}
        aria-label={localize('mobile.search')}
        className={searchActive ? 'm-tabbar-search is-active' : 'm-tabbar-search'}
        data-testid="mobile-tab-search"
        onClick={(event) => {
          // 已在搜索页时保留当前关键词，不重新进入。
          if (searchActive) event.preventDefault();
        }}
      >
        <Search aria-hidden size={18} strokeWidth={searchActive ? 2 : 1.65} />
      </Link>
    </div>
  );
}
