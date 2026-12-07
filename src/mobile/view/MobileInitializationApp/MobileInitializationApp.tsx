import '@hamsterbase/ui/mobile/styles.css';
import '@/mobile/view/shared/styles/mobile.css';
import { Navigate, Route, Routes } from 'react-router';
import {
  MOBILE_SETUP_LEGACY_PATH,
  MOBILE_SETUP_NEW_PATH,
  MOBILE_SETUP_PATH,
  MOBILE_SETUP_RESTORE_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { LegacyDataPage } from '@/mobile/view/pages/Setup/LegacyDataPage/LegacyDataPage';
import { NewLibraryPage } from '@/mobile/view/pages/Setup/NewLibraryPage/NewLibraryPage';
import { RestoreLibraryPage } from '@/mobile/view/pages/Setup/RestoreLibraryPage/RestoreLibraryPage';
import { SetupIndexPage } from '@/mobile/view/pages/Setup/SetupIndexPage/SetupIndexPage';
import { MobileAppUpdateDialog } from '@/mobile/view/shared/components/MobileAppUpdateDialog/MobileAppUpdateDialog';
import { MobileToastHost } from '@/mobile/view/shared/components/MobileToastHost/MobileToastHost';

/** 移动端资料库初始化外壳：完全独立的移动端初始化路由。 */
export function MobileInitializationApp() {
  return (
    <div className="m-app" data-testid="mobile-initialization-app">
      <Routes>
        <Route path={MOBILE_SETUP_PATH} element={<SetupIndexPage />} />
        <Route path={MOBILE_SETUP_NEW_PATH} element={<NewLibraryPage />} />
        <Route path={MOBILE_SETUP_RESTORE_PATH} element={<RestoreLibraryPage />} />
        <Route path={MOBILE_SETUP_LEGACY_PATH} element={<LegacyDataPage />} />
        <Route path="*" element={<Navigate replace to={MOBILE_SETUP_PATH} />} />
      </Routes>
      <MobileAppUpdateDialog />
      <MobileToastHost />
    </div>
  );
}
