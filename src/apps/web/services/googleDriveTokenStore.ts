import { z } from 'zod';
import { hasOwn } from '@/base/utils/hasOwn';
import {
  GoogleAuthRevokedError,
  GoogleOAuthCancelledError,
  type GoogleDriveTokenProvider,
  type GoogleDriveTokens,
  refreshGoogleDriveTokens,
} from '@hamsterbase/library';

/**
 * 独立存储键：保存网页版 Google Drive OAuth 凭据，不侵入既有 `hamsterbase.configuration.v1` 结构。
 */
export const GOOGLE_DRIVE_CREDENTIALS_STORAGE_KEY = 'hamsterbase.google-drive.credentials.v1';

const REFRESH_BUFFER_MS = 60_000;

const storedEntrySchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
  email: z.string().min(1).optional(),
});

const storedMapSchema = z.object({
  version: z.literal(1),
  credentials: z.record(z.string(), storedEntrySchema),
});

function readAll(): Record<string, GoogleDriveTokens> {
  try {
    const raw = localStorage.getItem(GOOGLE_DRIVE_CREDENTIALS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = storedMapSchema.safeParse(JSON.parse(raw));
    return parsed.success ? { ...parsed.data.credentials } : {};
  } catch {
    return {};
  }
}

function writeAll(credentials: Record<string, GoogleDriveTokens>): void {
  localStorage.setItem(
    GOOGLE_DRIVE_CREDENTIALS_STORAGE_KEY,
    JSON.stringify({ version: 1, credentials }),
  );
}

export function readGoogleDriveTokens(libraryScope: string): GoogleDriveTokens | undefined {
  return readAll()[libraryScope];
}

export function writeGoogleDriveTokens(libraryScope: string, tokens: GoogleDriveTokens): void {
  const current = readAll();
  current[libraryScope] = tokens;
  writeAll(current);
}

export function deleteGoogleDriveTokens(libraryScope: string): void {
  const current = readAll();
  if (!hasOwn(current, libraryScope)) return;
  delete current[libraryScope];
  writeAll(current);
}

function sameCredentials(current: GoogleDriveTokens, original: GoogleDriveTokens) {
  return (
    current.accessToken === original.accessToken &&
    current.refreshToken === original.refreshToken &&
    current.expiresAt === original.expiresAt &&
    current.email === original.email
  );
}

export function createBrowserGoogleDriveTokenProvider(
  libraryScope: string,
  options: { readonly fetch?: typeof fetch; readonly signal?: () => AbortSignal } = {},
): GoogleDriveTokenProvider {
  let inflight:
    | { signal?: AbortSignal; tokens: GoogleDriveTokens; promise: Promise<string> }
    | undefined;

  return {
    async getAccessToken(requestOptions) {
      const signal = options.signal?.();
      if (signal?.aborted) throw new GoogleOAuthCancelledError();
      const stored = readGoogleDriveTokens(libraryScope);
      if (!stored?.refreshToken) {
        throw new GoogleAuthRevokedError();
      }
      const force = requestOptions?.forceRefresh === true;
      if (!force && stored.accessToken && stored.expiresAt - Date.now() > REFRESH_BUFFER_MS) {
        return stored.accessToken;
      }
      if (inflight && inflight.signal === signal && sameCredentials(stored, inflight.tokens))
        return inflight.promise;
      const promise = refreshGoogleDriveTokens(stored, { fetch: options.fetch, signal })
        .then((refreshed) => {
          // 删除、重连或重新授权后，迟到的响应不能写回旧凭据。
          const current = readGoogleDriveTokens(libraryScope);
          if (signal?.aborted || !current || !sameCredentials(current, stored))
            throw new GoogleOAuthCancelledError();
          writeGoogleDriveTokens(libraryScope, refreshed);
          return refreshed.accessToken;
        })
        .finally(() => {
          if (inflight?.promise === promise) inflight = undefined;
        });
      inflight = { signal, tokens: stored, promise };
      return promise;
    },
  };
}
