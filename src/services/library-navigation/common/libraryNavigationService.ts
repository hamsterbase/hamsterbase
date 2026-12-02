import { createDecorator } from '@hamsterbase/foundation/instantiation';

/** 宿主决定在当前页面切换资料库，或打开、聚焦相应窗口。 */
export interface LibraryNavigationService {
  open(id: string): Promise<void>;
  openPicker(): Promise<void>;
}

export const ILibraryNavigationService = createDecorator<LibraryNavigationService>(
  'hamsterbase.libraryNavigation',
);
