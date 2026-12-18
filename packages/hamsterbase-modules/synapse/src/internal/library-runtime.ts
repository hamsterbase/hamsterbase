import type {
  CreateLibraryOptions,
  CreateLibraryResult,
  LibraryClient,
  LibraryOptions,
  OpenLibraryOptions,
  VerifyLibraryOptions,
} from '../library.js';
import type { Namespace } from '../namespace.js';

import { equalBytes, utf8 } from './bytes.js';
import { bypassInlineGetOptions, readInlineMetadata } from './inline-metadata.js';
import { sealEnvelope } from './crypto/envelope.js';
import {
  deriveLibraryKeys,
  generateRecoveryPhrase,
  normalizeRecoveryPhrase,
} from './crypto/keys.js';
import type { LibraryKeys } from './crypto/keys.js';
import { NamespaceRuntime } from './namespace-runtime.js';
import { LocalRepository } from './repositories/local.js';
import { decodeGeneration, RemoteRepository } from './repositories/remote.js';
import { assertNamespaceName } from './schemas.js';
import { libraryGenerationKey } from './storage-keys/remote.js';
import { wrapLogger } from './sync-utils.js';

const MARKER_BYTES = utf8('{"format":"hamsterbase_library_v1"}');

export class MissingLibraryMarkerError extends Error {}

class LibraryClientImpl implements LibraryClient {
  private readonly initializingGenerations = new Map<string, Promise<string>>();

  constructor(
    private readonly options: LibraryOptions,
    private readonly keys: LibraryKeys,
  ) {}

  async openNamespace(
    name: string,
    options?: Parameters<LibraryClient['openNamespace']>[1],
  ): Promise<Namespace> {
    assertNamespaceName(name);
    const logger = wrapLogger(this.options.logger);
    const local = new LocalRepository({
      namespace: name,
      scope: this.keys.libraryScope,
      local: this.options.providers.local,
      logger,
    });
    const remote = new RemoteRepository(
      this.options.providers.remote,
      this.keys.dataKey,
      this.keys.libraryScope,
      name,
      this.options.gzipMediaTypes ?? [],
      this.initializingGenerations,
      options?.beforeAssetWrite,
    );
    return new NamespaceRuntime(
      name,
      local,
      remote,
      logger,
      (strict, onInline) =>
        verifyLibraryMarker(this.options.providers.remote, this.keys.libraryScope, {
          strict,
          onInline,
        }),
      options?.onMissingItem,
    );
  }
}

export async function verifyLibraryMarker(
  remote: LibraryOptions['providers']['remote'],
  scope: string,
  options?: {
    readonly strict?: boolean;
    readonly missingMessage?: string;
    readonly onInline?: () => void;
  },
): Promise<void> {
  const marker = await readInlineMetadata(
    remote,
    `${scope}/library.json`,
    (bytes) => {
      if (!equalBytes(bytes, MARKER_BYTES)) {
        throw new Error('library marker mismatch: refusing to use this remote');
      }
    },
    options?.strict,
  );
  if (!marker) {
    throw new MissingLibraryMarkerError(
      options?.missingMessage ?? 'library not found or recovery phrase is wrong',
    );
  }
  if (marker.inline) options?.onInline?.();
  marker.commit?.();
}

async function createMarker(
  { providers: { remote }, recoveryPhrase }: CreateLibraryOptions,
  { libraryScope: scope, dataKey }: LibraryKeys,
): Promise<void> {
  const key = `${scope}/library.json`;
  if ((await remote.get(key, { fresh: true })) !== undefined) {
    throw new Error('library already exists');
  }
  // 重建前必须验证旧实例的正文，避免内联值掩盖损坏或未来版本。
  const generation = libraryGenerationKey(scope);
  const stored =
    recoveryPhrase !== undefined
      ? await remote.get(generation, bypassInlineGetOptions())
      : undefined;
  if (stored !== undefined) {
    await decodeGeneration(dataKey, stored);
    await remote.put(
      generation,
      await sealEnvelope(dataKey, crypto.getRandomValues(new Uint8Array(16))),
    );
  }
  await remote.put(key, MARKER_BYTES);
  await verifyLibraryMarker(remote, scope, {
    strict: true,
    missingMessage: 'library marker missing after creation',
  });
}

export async function createLibraryRuntime(
  options: CreateLibraryOptions,
): Promise<CreateLibraryResult> {
  const recoveryPhrase = options.recoveryPhrase ?? generateRecoveryPhrase();
  const keys = await deriveLibraryKeys(recoveryPhrase);
  await createMarker(options, keys);
  const library = new LibraryClientImpl(options, keys);
  return {
    library,
    recoveryPhrase:
      options.recoveryPhrase === undefined
        ? recoveryPhrase
        : normalizeRecoveryPhrase(recoveryPhrase),
  };
}

export async function openLibraryRuntime(options: OpenLibraryOptions): Promise<LibraryClient> {
  const keys = await deriveLibraryKeys(options.recoveryPhrase);
  return new LibraryClientImpl(options, keys);
}

export async function verifyLibraryRuntime(options: VerifyLibraryOptions): Promise<void> {
  const keys = await deriveLibraryKeys(options.recoveryPhrase);
  await verifyLibraryMarker(options.remote, keys.libraryScope, { strict: true });
}
