import type { OpenLibraryRequest } from '@/services/library/common/libraryService';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

/** 本次资料库工作台的启动参数。 */
export type LibraryLaunch =
  | { readonly mode: 'normal'; readonly library: OpenLibraryRequest }
  | { readonly mode: 'experience' };

export const ILibraryLaunch = createDecorator<LibraryLaunch>('hamsterbase.desktopLaunch');
