import type { FolderCreation, S3Transport } from '@hamsterbase/library';

export interface PrivateLibraryEntry {
  readonly libraryId: string;
  readonly scope: string;
  readonly name: string;
  readonly createdAt: number;
  readonly synced: boolean;
  readonly syncProvider?: 's3' | 'google-drive';
}

export interface PrivateLibraryRegistry {
  readonly libraries: readonly PrivateLibraryEntry[];
  create(options: FolderCreation, transport: S3Transport): Promise<void>;
  rename(libraryId: string, name: string): Promise<void>;
  select(libraryId?: string): Promise<void>;
  markForDeletion(libraryId: string): Promise<void>;
}

export type ChangeLibrary = (save: () => Promise<void>) => Promise<void>;
