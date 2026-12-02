import type { FolderCreation } from '@/core/folderLibrary';
import type { S3Transport } from '@/services/synapse/common/createS3Remote';

export interface PrivateLibraryEntry {
  readonly libraryId: string;
  readonly scope: string;
  readonly name: string;
  readonly createdAt: number;
  readonly synced: boolean;
}

export interface PrivateLibraryRegistry {
  readonly libraries: readonly PrivateLibraryEntry[];
  create(options: FolderCreation, transport: S3Transport): Promise<void>;
  select(libraryId?: string): Promise<void>;
  markForDeletion(libraryId: string): Promise<void>;
}

export type ChangeLibrary = (save: () => Promise<void>) => Promise<void>;
