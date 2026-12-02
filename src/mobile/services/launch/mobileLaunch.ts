import type { OpenLibraryRequest } from '@/services/library/common/libraryService';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export type MobileLaunch =
  | {
      readonly mode: 'normal';
      readonly library: OpenLibraryRequest;
    }
  | { readonly mode: 'experience' };

export const IMobileLaunch = createDecorator<MobileLaunch>('hamsterbase.mobile.launch');
