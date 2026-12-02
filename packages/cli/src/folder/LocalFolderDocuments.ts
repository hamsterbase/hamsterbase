import type { Namespace } from '@hamsterbase-vendor/synapse';
import { createMemoryLocalBackend } from '@hamsterbase-vendor/synapse/providers/local-backend/memory';
import { localize } from '@/base/locales/nls';
import { WebpageDocument } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import { inspectFolder } from '@/electron/main/folderConfig';
import { SynapseLibraryDocuments } from '@/services/synapse/common/SynapseLibraryDocuments';
import {
  catalogBookmark,
  WebpageNotDownloadedError,
  type LibraryDocumentEntry,
} from '@/services/synapse/common/libraryDocuments';
import { readCliCatalog } from './cliReplica';
import { openWebpages, readFolderConnection } from './namespaces';

export class LocalFolderDocuments extends SynapseLibraryDocuments {
  private catalog?: ReturnType<typeof readCliCatalog>;

  constructor(
    private readonly source: Awaited<ReturnType<typeof inspectFolder>>,
    folder: Namespace,
  ) {
    super(folder, true);
  }

  private cachedCatalog() {
    return (this.catalog ??= readCliCatalog(this.source));
  }

  override async entries(): Promise<LibraryDocumentEntry[]> {
    const entries = new Map<string, LibraryDocumentEntry>();
    for (const entry of await this.cachedCatalog())
      entries.set(entry.id, { ...entry, remoteOnly: true });
    for (const entry of await super.entries()) entries.set(entry.id, entry);
    return [...entries.values()];
  }

  protected override async document(id: WebpageId) {
    const item = await this.namespace.getItem(id);
    if (item) return new WebpageDocument(item);
    if ((await this.cachedCatalog()).some((entry) => entry.id === id))
      throw new WebpageNotDownloadedError();
    throw new Error(localize('error.webpageContentMissing', { webpageId: id }));
  }

  override async readWebpageInfo(id: WebpageId) {
    try {
      return await super.readWebpageInfo(id);
    } catch (error) {
      if (error instanceof WebpageNotDownloadedError) {
        const bookmark = catalogBookmark(
          (await this.cachedCatalog()).find((entry) => entry.id === id),
        );
        if (bookmark) return bookmark;
      }
      throw error;
    }
  }

  override async snapshot(id: WebpageId, allowDeleted: boolean) {
    try {
      return await super.snapshot(id, allowDeleted);
    } catch (error) {
      if (error instanceof WebpageNotDownloadedError) {
        const bookmark = catalogBookmark(
          (await this.cachedCatalog()).find((entry) => entry.id === id),
        );
        if (bookmark && (allowDeleted || !bookmark.summary.isDeleted))
          throw new Error(localize('import.noSnapshot'), { cause: error });
      }
      throw error;
    }
  }

  async hasSyncTarget() {
    return Boolean(await readFolderConnection(this.source));
  }
}

export async function withLocalFolderDocuments<T>(
  directory: string,
  run: (documents: LocalFolderDocuments) => Promise<T>,
) {
  const source = await inspectFolder(directory);
  const local = createMemoryLocalBackend();
  try {
    const namespace = await openWebpages(source, local);
    return await run(new LocalFolderDocuments(source, namespace));
  } finally {
    await local.dispose();
  }
}
