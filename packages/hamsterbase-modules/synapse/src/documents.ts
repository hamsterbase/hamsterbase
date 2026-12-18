export {
  type DocTarget,
  canonicalVersion,
  createEmptyDoc,
  documentVersion,
  encodedVersion,
  exportSnapshot,
  forkCommittedDocument,
  isEmptyVersion,
  sameVersion,
  versionHashOf,
} from './internal/loro-docs.js';
export { CatalogDocument } from './internal/models/catalog.js';
export { mergeHeads } from './internal/head-sync/index.js';
