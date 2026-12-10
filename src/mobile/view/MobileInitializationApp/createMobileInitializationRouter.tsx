import { createBrowserRouter } from 'react-router';
import { withMobilePageTransition } from '@/mobile/view/shared/router/withMobilePageTransition';
import { MobileInitializationApp } from './MobileInitializationApp';

export function createMobileInitializationRouter() {
  return withMobilePageTransition(
    createBrowserRouter([{ path: '*', element: <MobileInitializationApp /> }]),
  );
}
