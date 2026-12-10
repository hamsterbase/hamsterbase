import { createBrowserRouter } from 'react-router';
import { withMobilePageTransition } from '@/mobile/view/shared/router/withMobilePageTransition';
import { MobileLibraryApp } from './MobileLibraryApp';

export function createMobileLibraryRouter() {
  return withMobilePageTransition(
    createBrowserRouter([{ path: '*', element: <MobileLibraryApp /> }]),
  );
}
