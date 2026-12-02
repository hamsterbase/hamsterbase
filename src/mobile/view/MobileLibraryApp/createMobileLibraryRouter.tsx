import { createBrowserRouter } from 'react-router';
import { MobileLibraryApp } from './MobileLibraryApp';

export function createMobileLibraryRouter() {
  return createBrowserRouter([{ path: '*', element: <MobileLibraryApp /> }]);
}
