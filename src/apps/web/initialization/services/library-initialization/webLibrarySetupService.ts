import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type {
  CreateLibraryRequest,
  LibraryConfiguration,
  RestoreLibraryRequest,
} from '@/apps/web/services/libraryConfiguration';
import type { S3StorageConnection } from '@/core/storageConnection';

export interface LibraryInitializationState {
  error?: string;
  libraries: readonly Pick<LibraryConfiguration, 'libraryId' | 'name' | 'storage'>[];
  loading: boolean;
}
export interface WebLibrarySetupService {
  readonly state: Readonly<LibraryInitializationState>;
  readonly onDidChange: Event<void>;
  refresh(): Promise<void>;
  enterExperience(): Promise<void>;
  downloadRecoveryFile(phrase: string): void;
  prepare(storage: S3StorageConnection): Promise<string>;
  create(request: CreateLibraryRequest): Promise<void>;
  restore(request: RestoreLibraryRequest): Promise<void>;
  remove(id: string): Promise<void>;
}
export const IWebLibrarySetupService = createDecorator<WebLibrarySetupService>(
  'hamsterbase.webLibrarySetup',
);
