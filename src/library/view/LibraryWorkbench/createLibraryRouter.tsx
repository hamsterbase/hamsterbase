import { createBrowserRouter } from 'react-router';
import { LibraryWorkbench, type LibraryWorkbenchProps } from './LibraryWorkbench';

export function createLibraryRouter(view: LibraryWorkbenchProps) {
  return createBrowserRouter([{ path: '*', element: <LibraryWorkbench {...view} /> }]);
}
