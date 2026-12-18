import '@hamsterbase-modules/ui-mobile/styles.css';
import '@/mobile/view/shared/styles/mobile.css';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import {
  MOBILE_SETUP_LEGACY_PATH,
  MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH,
  MOBILE_SETUP_NEW_LOCAL_PATH,
  MOBILE_SETUP_NEW_PATH,
  MOBILE_SETUP_NEW_S3_PATH,
  MOBILE_SETUP_PATH,
  MOBILE_SETUP_RESTORE_GOOGLE_DRIVE_PATH,
  MOBILE_SETUP_RESTORE_PATH,
  MOBILE_SETUP_RESTORE_S3_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { LegacyDataPage } from '@/mobile/view/pages/Setup/LegacyDataPage/LegacyDataPage';
import { NewLibraryPage } from '@/mobile/view/pages/Setup/NewLibraryPage/NewLibraryPage';
import { RestoreLibraryPage } from '@/mobile/view/pages/Setup/RestoreLibraryPage/RestoreLibraryPage';
import { SetupIndexPage } from '@/mobile/view/pages/Setup/SetupIndexPage/SetupIndexPage';
import { MobileAppUpdateDialog } from '@/mobile/view/shared/components/MobileAppUpdateDialog/MobileAppUpdateDialog';
import { MobileToastHost } from '@/mobile/view/shared/components/MobileToastHost/MobileToastHost';
import { avoidKeyboard } from '@/mobile/view/MobileLibraryApp/avoidKeyboard';

/** 移动端资料库初始化外壳：完全独立的移动端初始化路由。 */
export function MobileInitializationApp() {
  const location = useLocation();
  const hasLegacyBottomBar = location.pathname === MOBILE_SETUP_LEGACY_PATH;
  return (
    <div
      ref={avoidKeyboard}
      className={hasLegacyBottomBar ? 'm-app has-legacy-bottom-bar' : 'm-app'}
      data-testid="mobile-initialization-app"
    >
      <Routes>
        <Route path={MOBILE_SETUP_PATH} element={<SetupIndexPage />} />
        <Route path={MOBILE_SETUP_NEW_PATH} element={<NewLibraryPage key="choice" />} />
        <Route
          path={MOBILE_SETUP_NEW_LOCAL_PATH}
          element={<NewLibraryPage key="local" mode="local" />}
        />
        <Route
          path={MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH}
          element={<NewLibraryPage key="google-drive" mode="google-drive" />}
        />
        <Route path={MOBILE_SETUP_NEW_S3_PATH} element={<NewLibraryPage key="s3" mode="s3" />} />
        <Route path={MOBILE_SETUP_RESTORE_PATH} element={<RestoreLibraryPage key="choice" />} />
        <Route
          path={MOBILE_SETUP_RESTORE_GOOGLE_DRIVE_PATH}
          element={<RestoreLibraryPage key="google-drive" provider="google-drive" />}
        />
        <Route
          path={MOBILE_SETUP_RESTORE_S3_PATH}
          element={<RestoreLibraryPage key="s3" provider="s3" />}
        />
        <Route path={MOBILE_SETUP_LEGACY_PATH} element={<LegacyDataPage />} />
        <Route path="*" element={<Navigate replace to={MOBILE_SETUP_PATH} />} />
      </Routes>
      <MobileAppUpdateDialog />
      <MobileToastHost />
    </div>
  );
}
