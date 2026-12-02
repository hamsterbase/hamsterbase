import { webpageId } from '@/core/domainTypes';
import type { WebpageCatalogSummary } from '@/core/documentModels';
import type {
  LibraryDocumentEntry,
  SavedWebpage,
} from '@/services/synapse/common/libraryDocuments';

export function collectAssetOwners(entries: readonly LibraryDocumentEntry[]) {
  const owners = new Map<string, SavedWebpage & Pick<LibraryDocumentEntry, 'remoteOnly'>>();
  for (const { id, summary, remoteOnly } of entries) {
    const webpage = summary as WebpageCatalogSummary;
    const assetId = webpage.snapshotAssetId;
    if (typeof assetId !== 'string') continue;
    const existing = owners.get(assetId);
    // 旧版本可能留下多份同内容的网页。优先保留在库的网页，其余取最近删除的一份。
    if (
      existing &&
      (existing.summary.isDeleted !== 1 ||
        (webpage.isDeleted === 1 && existing.summary.updatedAt >= webpage.updatedAt))
    )
      continue;
    owners.set(assetId, { id: webpageId(id), summary: webpage, remoteOnly });
  }
  return owners;
}
