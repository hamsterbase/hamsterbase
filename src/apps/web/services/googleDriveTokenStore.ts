import { z } from 'zod';
import { hasOwn } from '@/base/utils/hasOwn';
import {
  GoogleAuthRevokedError,
  type GoogleDriveTokenProvider,
  type GoogleDriveTokens,
} from '@/core/googleDrive';
import { refreshGoogleDriveTokens } from '@/services/synapse/common/googleDriveOAuth';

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

export function createBrowserGoogleDriveTokenProvider(
  libraryScope: string,
  options: { readonly fetch?: typeof fetch } = {},
): GoogleDriveTokenProvider {
  let inflight: Promise<string> | undefined;

  return {
    async getAccessToken(requestOptions) {
      const stored = readGoogleDriveTokens(libraryScope);
      if (!stored?.refreshToken) {
        throw new GoogleAuthRevokedError();
      }
      const force = requestOptions?.forceRefresh === true;
      if (!force && stored.accessToken && stored.expiresAt - Date.now() > REFRESH_BUFFER_MS) {
        return stored.accessToken;
      }
      if (inflight) return inflight;
      inflight = (async () => {
        const latest = readGoogleDriveTokens(libraryScope) ?? stored;
        const refreshed = await refreshGoogleDriveTokens(latest, { fetch: options.fetch });
        writeGoogleDriveTokens(libraryScope, refreshed);
        return refreshed.accessToken;
      })().finally(() => {
        inflight = undefined;
      });
      return inflight;
    },
  };
}
