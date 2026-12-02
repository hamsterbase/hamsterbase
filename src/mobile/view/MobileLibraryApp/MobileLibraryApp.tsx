import '@hamsterbase/ui/mobile/styles.css';
import '@/mobile/view/shared/styles/mobile.css';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import {
  getActiveMobileTab,
  MOBILE_COLLECTION_ROUTE,
  MOBILE_INBOX_PATH,
  MOBILE_LIBRARY_PATH,
  MOBILE_READER_ROUTE,
  MOBILE_SEARCH_PATH,
  MOBILE_SETTINGS_ACCOUNT_PATH,
  MOBILE_SETTINGS_PATH,
  MOBILE_TRANSLATION_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { MobileTabBar } from '@/mobile/view/shared/components/MobileTabBar/MobileTabBar';
import { MobileToastHost } from '@/mobile/view/shared/components/MobileToastHost/MobileToastHost';
import { CollectionPage } from '@/mobile/view/pages/Collection/CollectionPage/CollectionPage';
import { InboxPage } from '@/mobile/view/pages/Inbox/InboxPage/InboxPage';
import { LibraryPage } from '@/mobile/view/pages/Library/LibraryPage/LibraryPage';
import { ReaderPage } from '@/mobile/view/pages/Reader/ReaderPage/ReaderPage';
import { SearchPage } from '@/mobile/view/pages/Search/SearchPage/SearchPage';
import { AccountPage } from '@/mobile/view/pages/Settings/AccountPage/AccountPage';
import { SettingsPage } from '@/mobile/view/pages/Settings/SettingsPage/SettingsPage';
import { TranslationPage } from '@/mobile/view/pages/Settings/TranslationPage/TranslationPage';

/** 移动端资料库主应用外壳：待读、资料库、设置与搜索四个入口共用底部导航栏，二级页自动隐藏导航栏。 */
export function MobileLibraryApp() {
  const location = useLocation();
  const activeTab = getActiveMobileTab(location.pathname);

  return (
    <div className={activeTab ? 'm-app has-tabbar' : 'm-app'} data-testid="mobile-library-app">
      <div className="m-tab-content">
        <Routes>
          <Route path={MOBILE_INBOX_PATH} element={<InboxPage />} />
          <Route path={MOBILE_LIBRARY_PATH} element={<LibraryPage />} />
          <Route path={MOBILE_SEARCH_PATH} element={<SearchPage />} />
          <Route path={MOBILE_COLLECTION_ROUTE} element={<CollectionPage />} />
          <Route path={MOBILE_READER_ROUTE} element={<ReaderPage />} />
          <Route path={MOBILE_SETTINGS_PATH} element={<SettingsPage />} />
          <Route path={MOBILE_SETTINGS_ACCOUNT_PATH} element={<AccountPage />} />
          <Route path={MOBILE_TRANSLATION_PATH} element={<TranslationPage />} />
          <Route path="*" element={<Navigate replace to={MOBILE_INBOX_PATH} />} />
        </Routes>
      </div>
      {activeTab ? <MobileTabBar current={activeTab} /> : null}
      <MobileToastHost />
    </div>
  );
}
