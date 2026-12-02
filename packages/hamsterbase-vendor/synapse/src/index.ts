export type {
  AssetChunkRef,
  AssetMeta,
  AssetProgress,
  AssetRef,
} from './assets.js';

export {
  createLibrary,
  deriveLibraryScope,
  normalizeRecoveryPhrase,
  openLibrary,
  verifyLibrary,
} from './library.js';

export type {
  CreateLibraryOptions,
  CreateLibraryResult,
  LibraryClient,
  LibraryOptions,
  LibraryProviders,
  OpenLibraryOptions,
  VerifyLibraryOptions,
} from './library.js';

export type {
  CatalogEntry,
  CatalogGroup,
  ItemSummary,
  Namespace,
  PublishedItem,
  NamespaceSyncScope,
} from './namespace.js';

export type {
  LocalBackend,
  LocalRecordStore,
} from './providers/local-backend/index.js';

export type {
  ObjectStorage,
  ObjectStorageGetOptions,
} from './providers/object-storage/index.js';

export { probeObjectStorage } from './providers/object-storage/index.js';

export { MissingAssetChunkError, UnsupportedFormatError } from './shared.js';

export type {
  AssetId,
  ChunkId,
  ItemId,
  Logger,
  MediaType,
} from './shared.js';

export type {
  FullSyncPhase,
  FullSyncProgress,
  FullSyncScanProgress,
  SyncProgressCounter,
} from './sync.js';
