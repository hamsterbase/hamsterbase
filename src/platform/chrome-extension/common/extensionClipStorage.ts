export const EXTENSION_SAVED_URLS_KEY = 'hamsterbase.extension.savedUrls.v1';

export interface ExtensionSavedUrlsIndex {
  readonly libraryId: string;
  /** normalizedUrl → webpageId */
  readonly urls: Record<string, string>;
  readonly updatedAt: number;
}

export type ExtensionRuntimeMessage =
  | { readonly type: 'recapture-tab'; readonly tabId: number }
  | { readonly type: 'refresh-badges' }
  | { readonly type: 'import-pending-clip'; readonly clipId: string };

export interface RecaptureTabResponse {
  readonly ok: boolean;
  readonly clipId?: string;
  readonly error?: string;
}

export interface ImportPendingClipResponse {
  readonly ok: boolean;
  readonly webpageId?: string;
  readonly error?: string;
}

export function isSavedUrlsIndex(value: unknown): value is ExtensionSavedUrlsIndex {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.libraryId === 'string' &&
    typeof candidate.updatedAt === 'number' &&
    typeof candidate.urls === 'object' &&
    candidate.urls !== null
  );
}
