import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { RecentFolder } from '@/core/folderLibrary';

export interface FolderSelectionService {
  readonly recent: readonly RecentFolder[];
  readonly error?: string;
  readonly onDidChange: Event<void>;
  pickExisting(): Promise<void>;
}
export const IFolderSelectionService = createDecorator<FolderSelectionService>(
  'hamsterbase.folderSelection',
);

export interface RecentFolderActions {
  open(folder: string): Promise<void>;
  reveal(folder: string): Promise<void>;
  forget(folder: string): Promise<void>;
}
export const IRecentFolderActions = createDecorator<RecentFolderActions>(
  'hamsterbase.recentFolderActions',
);
