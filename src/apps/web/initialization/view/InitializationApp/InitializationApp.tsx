import {
  DESKTOP_SETUP_NEW_GOOGLE_DRIVE_PATH,
  DESKTOP_SETUP_NEW_PATH,
  DESKTOP_SETUP_NEW_S3_PATH,
  DESKTOP_SETUP_PATH,
  DESKTOP_SETUP_RESTORE_GOOGLE_DRIVE_PATH,
  DESKTOP_SETUP_RESTORE_PATH,
  DESKTOP_SETUP_RESTORE_S3_PATH,
} from '@/apps/web/initialization/view/shared/initializationRoutes';
import { IndexPage as SetupIndexPage } from '@/apps/web/initialization/view/pages/Setup/IndexPage/IndexPage';
import { IndexPage as NewIndexPage } from '@/apps/web/initialization/view/pages/Setup/New/IndexPage/IndexPage';
import { GoogleDrivePage as NewGoogleDrivePage } from '@/apps/web/initialization/view/pages/Setup/New/GoogleDrivePage/GoogleDrivePage';
import { S3Page as NewS3Page } from '@/apps/web/initialization/view/pages/Setup/New/S3Page/S3Page';
import { IndexPage as RestoreIndexPage } from '@/apps/web/initialization/view/pages/Setup/Restore/IndexPage/IndexPage';
import { GoogleDrivePage as RestoreGoogleDrivePage } from '@/apps/web/initialization/view/pages/Setup/Restore/GoogleDrivePage/GoogleDrivePage';
import { S3Page as RestoreS3Page } from '@/apps/web/initialization/view/pages/Setup/Restore/S3Page/S3Page';
import { Navigate, Route, Routes } from 'react-router';

export function InitializationApp() {
  return (
    <Routes>
      <Route element={<SetupIndexPage />} path={DESKTOP_SETUP_PATH} />
      <Route element={<NewIndexPage />} path={DESKTOP_SETUP_NEW_PATH} />
      <Route element={<NewGoogleDrivePage />} path={DESKTOP_SETUP_NEW_GOOGLE_DRIVE_PATH} />
      <Route element={<NewS3Page />} path={DESKTOP_SETUP_NEW_S3_PATH} />
      <Route element={<RestoreIndexPage />} path={DESKTOP_SETUP_RESTORE_PATH} />
      <Route element={<RestoreGoogleDrivePage />} path={DESKTOP_SETUP_RESTORE_GOOGLE_DRIVE_PATH} />
      <Route element={<RestoreS3Page />} path={DESKTOP_SETUP_RESTORE_S3_PATH} />
      <Route element={<Navigate replace to={DESKTOP_SETUP_PATH} />} path="*" />
    </Routes>
  );
}
