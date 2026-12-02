import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { PendingClipRecord } from './clipStore';

export interface ExtensionHostService {
  readonly _serviceBrand: undefined;
  readonly isExtension: boolean;
  readPendingClip(clipId: string): Promise<PendingClipRecord | undefined>;
  deletePendingClip(clipId: string): Promise<void>;
  recaptureTab(tabId: number): Promise<PendingClipRecord | undefined>;
  publishSavedUrls(libraryId: string, urls: Record<string, string>): Promise<void>;
  onBackgroundImportRequest(handler: (clipId: string) => Promise<string | undefined>): () => void;
}

export const IExtensionHostService = createDecorator<ExtensionHostService>(
  'hamsterbase.extensionHostService',
);
