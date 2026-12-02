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
import {
  deriveLibraryKeys,
  generateRecoveryPhrase,
  normalizeRecoveryPhrase,
} from './crypto/keys.js';
import type { LibraryKeys } from './crypto/keys.js';
import { NamespaceRuntime } from './namespace-runtime.js';
import { LocalRepository } from './repositories/local.js';
import { RemoteRepository } from './repositories/remote.js';
import { assertNamespaceName } from './schemas.js';

const MARKER_BYTES = utf8('{"format":"hamsterbase_library_v1"}');

class LibraryClientImpl implements LibraryClient {
  constructor(
    private readonly options: LibraryOptions,
    private readonly keys: LibraryKeys,
  ) {}

  async openNamespace(
    name: string,
  ): Promise<Namespace> {
    assertNamespaceName(name);
    const local = new LocalRepository({
      namespace: name,
      scope: this.keys.libraryScope,
      local: this.options.providers.local,
      logger: this.options.logger,
    });
    const remote = new RemoteRepository(
      this.options.providers.remote,
      this.keys.dataKey,
      this.keys.libraryScope,
      name,
      this.options.gzipMediaTypes ?? [],
    );
    return new NamespaceRuntime(name, local, remote, this.options.logger);
  }
}

async function verifyMarker(
  remote: LibraryOptions['providers']['remote'],
  scope: string,
  missingMessage: string,
): Promise<void> {
  const key = `${scope}/library.json`;
  const stored = await remote.get(key, { fresh: true });
  if (stored === undefined) {
    throw new Error(missingMessage);
  }
  if (!equalBytes(stored, MARKER_BYTES)) {
    throw new Error('library marker mismatch: refusing to use this remote');
  }
}

async function createMarker(
  remote: LibraryOptions['providers']['remote'],
  scope: string,
): Promise<void> {
  const key = `${scope}/library.json`;
  if (await remote.get(key, { fresh: true }) !== undefined) {
    throw new Error('library already exists');
  }
  await remote.put(key, MARKER_BYTES);
  await verifyMarker(remote, scope, 'library marker missing after creation');
}

export async function createLibraryRuntime(
  options: CreateLibraryOptions,
): Promise<CreateLibraryResult> {
  const recoveryPhrase = options.recoveryPhrase ?? generateRecoveryPhrase();
  const keys = await deriveLibraryKeys(recoveryPhrase);
  await createMarker(options.providers.remote, keys.libraryScope);
  const library = new LibraryClientImpl(options, keys);
  return {
    library,
    recoveryPhrase: options.recoveryPhrase === undefined
      ? recoveryPhrase
      : normalizeRecoveryPhrase(recoveryPhrase),
  };
}

export async function openLibraryRuntime(
  options: OpenLibraryOptions,
): Promise<LibraryClient> {
  const keys = await deriveLibraryKeys(options.recoveryPhrase);
  return new LibraryClientImpl(options, keys);
}

export async function verifyLibraryRuntime(
  options: VerifyLibraryOptions,
): Promise<void> {
  const keys = await deriveLibraryKeys(options.recoveryPhrase);
  await verifyMarker(
    options.remote,
    keys.libraryScope,
    'library not found or recovery phrase is wrong',
  );
}
