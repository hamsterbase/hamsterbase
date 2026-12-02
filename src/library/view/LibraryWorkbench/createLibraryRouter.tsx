import { createBrowserRouter, createHashRouter } from 'react-router';
import { LibraryWorkbench, type LibraryWorkbenchProps } from './LibraryWorkbench';

export function createLibraryRouter(view: LibraryWorkbenchProps, hash = false) {
  const routes = [{ path: '*', element: <LibraryWorkbench {...view} /> }];
  return hash ? createHashRouter(routes) : createBrowserRouter(routes);
}
