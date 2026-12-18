import type { MessageKey } from '@/base/locales/common/messages';
import { BottomNav } from '@hamsterbase-modules/ui-mobile';
import { Inbox, Library, Settings, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ILibraryService } from '@/services/library/common/libraryService';
import {
  canPopMobileSearchHome,
  MOBILE_INBOX_PATH,
  MOBILE_LIBRARY_PATH,
  MOBILE_SETTINGS_PATH,
  readMobileSearchHomeTab,
  type MobileHomeTabId,
  type MobileTabId,
} from '@/mobile/services/routes/mobileRoutes';
import { MobileDockSearch } from './components/MobileDockSearch/MobileDockSearch';
import { MobileTabIcon } from './components/MobileTabIcon/MobileTabIcon';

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

interface MobileTab {
  readonly id: MobileHomeTabId;
  readonly to: string;
  readonly labelKey: MessageKey;
  readonly testId: string;
  readonly icon: LucideIcon;
}

const TABS: readonly MobileTab[] = [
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

/**
 * 底部悬浮导航栏：左侧为待读/资料库/设置纯图标胶囊，右侧为圆形搜索入口。
 * 进入搜索页后胶囊收起为单个分区图标，搜索入口展开为搜索框；输入时分区图标让位，右侧显示收起键盘按钮。
 */
export function MobileTabBar({ current }: MobileTabBarProps) {
  const libraryService = useService(ILibraryService);
  useWatchEvent(libraryService.onDidChange);
  const location = useLocation();
  const navigate = useNavigate();

  const hasSyncError = libraryService.getState().syncStatus === 'error';
  const searchActive = current === 'search';
  const [searchFocused, setSearchFocused] = useState(false);

  // 只在同一底栏内切换搜索页与分区时播放胶囊收起/展开动画，从阅读器等二级页返回时直接显示。
  const [previous, setPrevious] = useState(current);
  const [morphing, setMorphing] = useState(false);
  if (previous !== current) {
    setPrevious(current);
    setMorphing((previous === 'search') !== searchActive);
  }

  // 搜索页中导航胶囊收起为进入搜索前所在分区的图标，该分区记录在搜索页的路由状态里。
  const homeTab = current === 'search' ? readMobileSearchHomeTab(location.state) : current;
  const home = TABS.find((tab) => tab.id === homeTab) ?? TABS[0]!;

  const dockClassName = [
    'm-tabbar-dock',
    searchActive ? 'is-search' : '',
    searchFocused ? 'is-search-focused' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={dockClassName} data-testid="mobile-tabbar">
      {searchActive ? (
        <Link
          to={home.to}
          replace
          aria-label={localize(home.labelKey)}
          className={
            morphing ? 'm-dock-button m-dock-home is-entering' : 'm-dock-button m-dock-home'
          }
          data-testid="mobile-search-home"
          onClick={(event) => {
            if (
              event.button === 0 &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.altKey &&
              !event.shiftKey &&
              canPopMobileSearchHome(location.state)
            ) {
              event.preventDefault();
              void navigate(-1);
            }
          }}
        >
          <span className="m-tab-icon">
            <MobileTabIcon
              icon={home.icon}
              active={false}
              showSyncError={home.id === 'settings' && hasSyncError}
            />
          </span>
        </Link>
      ) : (
        <BottomNav
          aria-label={localize('mobile.nav')}
          current={current}
          maxVisibleItems={3}
          className={morphing ? 'is-entering' : undefined}
          classNames={classNames}
          renderLink={({ href, ...props }) => <Link {...props} to={href} />}
          items={TABS.map((tab) => ({
            id: tab.id,
            href: tab.to,
            label: localize(tab.labelKey),
            'data-testid': tab.testId,
            icon: (
              <MobileTabIcon
                icon={tab.icon}
                active={tab.id === current}
                showSyncError={tab.id === 'settings' && hasSyncError}
              />
            ),
          }))}
        />
      )}

      <MobileDockSearch active={searchActive} homeTab={homeTab} onFocusChange={setSearchFocused} />
    </div>
  );
}
