import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { LegacyFolderImportState } from '@/core/legacyFolderImport';

export interface LegacyFolderImportService {
  readonly _serviceBrand: undefined;
  readonly onProgress: Event<LegacyFolderImportState>;
  chooseFolder(): Promise<string | undefined>;
  start(folder: string): Promise<LegacyFolderImportState>;
  stop(): Promise<void>;
}

export const ILegacyFolderImportService = createDecorator<LegacyFolderImportService>(
  'hamsterbase.legacyFolderImport',
);
