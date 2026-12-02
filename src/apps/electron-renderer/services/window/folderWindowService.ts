import { createDecorator } from '@hamsterbase/foundation/instantiation';

export interface FolderWindowService {
  openNewLibrary(): Promise<void>;
  close(): Promise<void>;
}
export const IFolderWindowService = createDecorator<FolderWindowService>(
  'hamsterbase.folderWindow',
);
