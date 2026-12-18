import type { WebpageSnapshotFormat } from '@hamsterbase/domain';
export const MAX_VISIBLE_LEGACY_FOLDER_FAILURES = 50;

export type LegacyFolderImportPhase =
  | 'idle'
  | 'scanning'
  | 'importing'
  | 'saving'
  | 'done'
  | 'partial'
  | 'stopped'
  | 'error';

export interface LegacyFolderImportFailure {
  readonly id: string;
  readonly title: string;
  readonly error: string;
}

export interface LegacyFolderImportState {
  readonly phase: LegacyFolderImportPhase;
  readonly folder?: string;
  readonly total: number;
  readonly processed: number;
  readonly imported: number;
  readonly skipped: number;
  readonly failedCount: number;
  readonly failedItems: readonly LegacyFolderImportFailure[];
  readonly currentTitle?: string;
  readonly error?: string;
  readonly firstImportedFormat?: WebpageSnapshotFormat | 'bookmark';
}

export function initialLegacyFolderImportState(): LegacyFolderImportState {
  return {
    phase: 'idle',
    total: 0,
    processed: 0,
    imported: 0,
    skipped: 0,
    failedCount: 0,
    failedItems: [],
  };
}
