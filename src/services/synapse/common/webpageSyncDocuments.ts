import type { SyncDocuments } from '@hamsterbase-vendor/synapse-sync';
import { WEBPAGE_SUMMARY_SCHEMA_VERSION, WebpageDocument } from '@/core/documentModels';

export const webpageSyncDocuments: SyncDocuments = {
  assets: (doc) => [new WebpageDocument(doc).getSnapshotAsset()],
  summary: (doc) => new WebpageDocument(doc).getSummary(),
  summarySchemaVersion: WEBPAGE_SUMMARY_SCHEMA_VERSION,
};
