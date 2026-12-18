import type { ObjectStorage } from '@hamsterbase-modules/synapse';
import {
  createGoogleDriveObjectStorage,
  escapeDriveQueryString,
  GoogleDriveAppDataClient,
  type GoogleDriveAbortSignalSource,
  type GoogleDriveClientOptions,
} from '@hamsterbase-modules/synapse/providers/object-storage/google-drive';
import { z } from 'zod';
import { isValidGoogleDriveRootId } from './core/googleDriveFormSchema';
import { parseRecoveryPhrase } from './core/recoveryPhrase';
import {
  GoogleAuthRevokedError,
  GoogleDriveQuotaExceededError,
  type GoogleDriveLibraryManifest,
  type GoogleDriveTokenProvider,
} from './core/googleDrive';
import { resolveGoogleDriveApiOrigin } from './googleDriveOAuth';

const manifestSchema = z.object({
  version: z.literal(1),
  id: z.string().refine(isValidGoogleDriveRootId),
  name: z.string().min(1),
  createdAt: z.number(),
  recoveryPhrase: z.string().min(1),
});

export type AbortSignalSource = GoogleDriveAbortSignalSource;

export interface GoogleDriveTransportOptions {
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignalSource;
}

function clientOptions(options?: GoogleDriveTransportOptions): GoogleDriveClientOptions {
  return {
    ...options,
    apiOrigin: resolveGoogleDriveApiOrigin(),
    createError: {
      authRevoked: () => new GoogleAuthRevokedError(),
      quotaExceeded: () => new GoogleDriveQuotaExceededError(),
    },
  };
}

export function createGoogleDriveRemote(
  rootId: string,
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): ObjectStorage {
  return createGoogleDriveObjectStorage({
    rootId,
    tokenProvider,
    ...clientOptions(options),
  });
}

function manifestFileName(rootId: string): string {
  return `hb-manifest:${rootId}.json`;
}

function parseManifestBytes(bytes: Uint8Array | undefined): GoogleDriveLibraryManifest | undefined {
  if (!bytes) return undefined;
  try {
    const parsed = manifestSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (!parsed.success) return undefined;
    const normalizedPhrase = parseRecoveryPhrase(parsed.data.recoveryPhrase);
    if (!normalizedPhrase) return undefined;
    return {
      ...parsed.data,
      recoveryPhrase: normalizedPhrase,
    };
  } catch {
    return undefined;
  }
}

export async function findGoogleDriveLibraryManifest(
  rootId: string,
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): Promise<GoogleDriveLibraryManifest | undefined> {
  const client = new GoogleDriveAppDataClient(tokenProvider, clientOptions(options));
  const files = await client.listAppDataFiles(
    `appProperties has { key='t' and value='hb_lib' } and appProperties has { key='id' and value='${escapeDriveQueryString(
      rootId,
    )}' }`,
    10,
    'modifiedTime desc',
  );
  for (const file of files) {
    const manifest = parseManifestBytes(await client.downloadFile(file.id));
    if (manifest) return manifest;
  }
  return undefined;
}

export async function listGoogleDriveLibraryManifests(
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): Promise<readonly GoogleDriveLibraryManifest[]> {
  const client = new GoogleDriveAppDataClient(tokenProvider, clientOptions(options));
  const files = await client.listAppDataFiles(
    `appProperties has { key='t' and value='hb_lib' }`,
    1000,
    'modifiedTime desc',
  );
  const manifestsById = new Map<string, GoogleDriveLibraryManifest>();
  for (const file of files) {
    const manifest = parseManifestBytes(await client.downloadFile(file.id));
    if (manifest && !manifestsById.has(manifest.id)) {
      manifestsById.set(manifest.id, manifest);
    }
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- 按创建时间倒序返回。
  return [...manifestsById.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveGoogleDriveLibraryManifest(
  manifest: GoogleDriveLibraryManifest,
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): Promise<void> {
  const client = new GoogleDriveAppDataClient(tokenProvider, clientOptions(options));
  const payload = new TextEncoder().encode(JSON.stringify(manifest));
  await client.uploadAppDataFile(
    manifestFileName(manifest.id),
    {
      t: 'hb_lib',
      id: manifest.id,
    },
    payload,
  );
}

export async function updateGoogleDriveLibraryManifestName(
  rootId: string,
  name: string,
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): Promise<boolean> {
  const trimmed = name.trim();
  if (!trimmed || !isValidGoogleDriveRootId(rootId)) return false;
  const client = new GoogleDriveAppDataClient(tokenProvider, clientOptions(options));
  const files = await client.listAppDataFiles(
    `appProperties has { key='t' and value='hb_lib' } and appProperties has { key='id' and value='${escapeDriveQueryString(
      rootId,
    )}' }`,
    10,
    'modifiedTime desc',
  );
  for (const file of files) {
    const manifest = parseManifestBytes(await client.downloadFile(file.id));
    if (!manifest) continue;
    const updatedPayload = new TextEncoder().encode(
      JSON.stringify({
        ...manifest,
        name: trimmed,
      }),
    );
    await client.updateAppDataFile(file.id, updatedPayload);
    return true;
  }
  return false;
}
