import '@hamsterbase-modules/ui-mobile/styles.css';
import '@/mobile/view/shared/styles/mobile.css';
import { useState } from 'react';
import { X } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ClipboardBanner } from '@/base/react/webpage-import/ClipboardBanner/ClipboardBanner';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { IWebImportHost, type ClipboardLink } from '@/platform/web-import/common/webImportHost';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { WebpageImportDraft } from '@/services/webpage/common/WebpageImportDraft';
import { MobileImportSheet } from '@/mobile/view/shared/components/MobileImportSheet/MobileImportSheet';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import {
  getActiveMobileTab,
  MOBILE_COLLECTION_ROUTE,
  MOBILE_INBOX_PATH,
  MOBILE_LIBRARY_PATH,
  MOBILE_READER_ROUTE,
  MOBILE_EBOOK_ROUTE,
  MOBILE_EBOOKS_PATH,
  MOBILE_SEARCH_PATH,
  MOBILE_SETTINGS_ABOUT_PATH,
  MOBILE_SETTINGS_ACCOUNT_LOGIN_PATH,
  MOBILE_SETTINGS_ACCOUNT_PATH,
  MOBILE_SETTINGS_LIBRARY_NAME_PATH,
  MOBILE_SETTINGS_LIBRARY_PATH,
  MOBILE_SETTINGS_PATH,
  MOBILE_SETTINGS_READING_PATH,
  MOBILE_TRANSLATION_CONNECTION_PATH,
  MOBILE_TRANSLATION_PATH,
  MOBILE_VIEW_EDIT_ROUTE,
  MOBILE_VIEW_NEW_PATH,
  MOBILE_VIEW_ROUTE,
} from '@/mobile/services/routes/mobileRoutes';
import { MobileAppUpdateDialog } from '@/mobile/view/shared/components/MobileAppUpdateDialog/MobileAppUpdateDialog';
import { MobileTabBar } from '@/mobile/view/shared/components/MobileTabBar/MobileTabBar';
import { MobileToastHost } from '@/mobile/view/shared/components/MobileToastHost/MobileToastHost';
import {
  EbookShelfPage,
  type ShelfHistory,
} from '@/mobile/view/pages/Ebooks/EbookShelfPage/EbookShelfPage';
import { EbookReaderPage } from '@/mobile/view/pages/Ebooks/EbookReaderPage/EbookReaderPage';
import { CollectionPage } from '@/mobile/view/pages/Collection/CollectionPage/CollectionPage';
import { InboxPage } from '@/mobile/view/pages/Inbox/InboxPage/InboxPage';
import { LibraryPage } from '@/mobile/view/pages/Library/LibraryPage/LibraryPage';
import { ReaderPage } from '@/mobile/view/pages/Reader/ReaderPage/ReaderPage';
import { SearchPage } from '@/mobile/view/pages/Search/SearchPage/SearchPage';
import { AboutPage } from '@/mobile/view/pages/Settings/AboutPage/AboutPage';
import { AccountLoginPage } from '@/mobile/view/pages/Settings/AccountLoginPage/AccountLoginPage';
import { AccountPage } from '@/mobile/view/pages/Settings/AccountPage/AccountPage';
import { LibraryNamePage } from '@/mobile/view/pages/Settings/LibraryNamePage/LibraryNamePage';
import { LibrarySettingsPage } from '@/mobile/view/pages/Settings/LibrarySettingsPage/LibrarySettingsPage';
import { ReadingSettingsPage } from '@/mobile/view/pages/Settings/ReadingSettingsPage/ReadingSettingsPage';
import { SettingsPage } from '@/mobile/view/pages/Settings/SettingsPage/SettingsPage';
import { TranslationConnectionPage } from '@/mobile/view/pages/Settings/TranslationConnectionPage/TranslationConnectionPage';
import { TranslationPage } from '@/mobile/view/pages/Settings/TranslationPage/TranslationPage';
import { ViewEditorPage } from '@/mobile/view/pages/View/ViewEditorPage/ViewEditorPage';
import { ViewPage } from '@/mobile/view/pages/View/ViewPage/ViewPage';
import { avoidKeyboard } from './avoidKeyboard';

/** 移动端资料库主应用外壳：待读、资料库、设置与搜索四个入口共用底部导航栏，二级页自动隐藏导航栏。 */
export function MobileLibraryApp() {
  const location = useLocation();
  const host = useService(IWebImportHost);
  const pages = useService(IWebpageService);
  const analytics = useService(IAnalyticsService);
  useWatchEvent(host.onDidChange);
  const [shelfHistory, setShelfHistory] = useState<ShelfHistory>();
  const [draft, setDraft] = useState<WebpageImportDraft>();
  const open = (clip?: ClipboardLink) => {
    setDraft(new WebpageImportDraft(host, pages, clip, analytics));
    if (clip) host.dismiss();
  };
  const activeTab = getActiveMobileTab(location.pathname);

  return (
    <div
      ref={avoidKeyboard}
      className={activeTab ? 'm-app has-tabbar' : 'm-app'}
      data-testid="mobile-library-app"
    >
      <div className="m-tab-content">
        <Routes>
          <Route path={MOBILE_INBOX_PATH} element={<InboxPage onImport={() => open()} />} />
          <Route path={MOBILE_LIBRARY_PATH} element={<LibraryPage onImport={() => open()} />} />
          <Route path={MOBILE_SEARCH_PATH} element={<SearchPage />} />
          <Route path={MOBILE_COLLECTION_ROUTE} element={<CollectionPage />} />
          <Route path={MOBILE_VIEW_NEW_PATH} element={<ViewEditorPage />} />
          <Route path={MOBILE_VIEW_ROUTE} element={<ViewPage />} />
          <Route path={MOBILE_VIEW_EDIT_ROUTE} element={<ViewEditorPage />} />
          <Route
            path={MOBILE_EBOOKS_PATH}
            element={<EbookShelfPage history={shelfHistory} remember={setShelfHistory} />}
          />
          <Route path={MOBILE_EBOOK_ROUTE} element={<EbookReaderPage />} />
          <Route path={MOBILE_READER_ROUTE} element={<ReaderPage />} />
          <Route path={MOBILE_SETTINGS_PATH} element={<SettingsPage />} />
          <Route path={MOBILE_SETTINGS_ACCOUNT_PATH} element={<AccountPage />} />
          <Route path={MOBILE_SETTINGS_ACCOUNT_LOGIN_PATH} element={<AccountLoginPage />} />
          <Route path={MOBILE_SETTINGS_LIBRARY_PATH} element={<LibrarySettingsPage />} />
          <Route path={MOBILE_SETTINGS_LIBRARY_NAME_PATH} element={<LibraryNamePage />} />
          <Route path={MOBILE_SETTINGS_READING_PATH} element={<ReadingSettingsPage />} />
          <Route path={MOBILE_SETTINGS_ABOUT_PATH} element={<AboutPage />} />
          <Route path={MOBILE_TRANSLATION_PATH} element={<TranslationPage />} />
          <Route
            path={MOBILE_TRANSLATION_CONNECTION_PATH}
            element={<TranslationConnectionPage />}
          />
          <Route path="*" element={<Navigate replace to={MOBILE_INBOX_PATH} />} />
        </Routes>
      </div>
      {activeTab ? <MobileTabBar current={activeTab} /> : null}
      {host.candidate && !draft && (
        <ClipboardBanner
          url={host.candidate.url}
          onDismiss={() => host.dismiss()}
          actions={
            <>
              <button
                type="button"
                className="m-button is-primary"
                onClick={() => open(host.candidate)}
              >
                {localize('common.save')}
              </button>
              <button
                type="button"
                className="m-icon-button"
                aria-label={localize('common.close')}
                onClick={() => host.dismiss()}
              >
                <X aria-hidden size={18} strokeWidth={1.75} />
              </button>
            </>
          }
        />
      )}
      {draft && (
        <MobileImportSheet
          draft={draft}
          close={() => {
            draft.dispose();
            setDraft(undefined);
          }}
        />
      )}
      <MobileAppUpdateDialog />
      <MobileToastHost />
    </div>
  );
}
