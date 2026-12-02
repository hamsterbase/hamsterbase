import { resolve } from 'node:path';
import {
  catalogEntry,
  WebpageNotDownloadedError,
} from '@/services/synapse/common/libraryDocuments';
import { MissingAssetChunkError } from '@hamsterbase-vendor/synapse';
import type { WebpageId } from '@/core/domainTypes';
import type { LocalFolderDocuments } from './folder/LocalFolderDocuments';

export interface LibraryOptions {
  library?: string | number | (string | number)[];
}

export function libraryDirectory(options: LibraryOptions) {
  const library = Array.isArray(options.library) ? options.library.at(-1) : options.library;
  const folder =
    typeof library === 'number' ? String(library) : (library ?? process.env.HAMSTERBASE_LIBRARY);
  if (typeof folder !== 'string' || !folder.trim())
    throw new Error('请用 --library 指定资料库文件夹。');
  return folder;
}

export async function runWithLibrary(
  options: LibraryOptions,
  action: (documents: LocalFolderDocuments) => Promise<unknown>,
) {
  const { withLocalFolderDocuments } = await import('./folder/LocalFolderDocuments');
  const result = await withLocalFolderDocuments(libraryDirectory(options), action);
  console.log(JSON.stringify(result, null, 2));
}

export function downloadMessage(id: WebpageId, options: LibraryOptions) {
  const folder = resolve(libraryDirectory(options)).replaceAll("'", "'\\''");
  return `网页快照尚未下载到本机。请运行 hamsterbase --library '${folder}' sync --id ${id}`;
}

export async function readLocalSnapshot(
  documents: LocalFolderDocuments,
  id: WebpageId,
  allowDeleted: boolean,
  options: LibraryOptions,
) {
  try {
    return await documents.snapshot(id, allowDeleted);
  } catch (error) {
    if (!(error instanceof MissingAssetChunkError || error instanceof WebpageNotDownloadedError))
      throw error;
    if (!(await documents.hasSyncTarget()))
      throw new Error('本地快照不完整，请检查文件夹或从资料库备份恢复。', { cause: error });
    throw new Error(downloadMessage(id, options), { cause: error });
  }
}

export async function catalogEntries(documents: LocalFolderDocuments) {
  await documents.sync();
  return (await documents.entries())
    .filter(({ summary }) => summary.isDeleted !== 1)
    .map(catalogEntry);
}
