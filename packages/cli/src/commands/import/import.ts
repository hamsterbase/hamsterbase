import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { CAC } from 'cac';
import { DomUtils, parseDocument } from 'htmlparser2';
import { contentHash } from '@hamsterbase-vendor/synapse/internal/crypto/hash';
import { errorMessage } from '@/base/utils/error';
import { fallbackTitle, mediaTypeForExtension, snapshotFormat } from '@/core/snapshotFileName';
import type { LocalFolderDocuments } from '../../folder/LocalFolderDocuments';
import { collectAssetOwners } from '@/services/webpage/common/collectAssetOwners';
import { downloadMessage, runWithLibrary, type LibraryOptions } from '../../library';
import { snapshotHtml } from '../../snapshotHtml';

async function importFile(
  path: string,
  documents: LocalFolderDocuments,
  owners: ReturnType<typeof collectAssetOwners>,
  options: LibraryOptions,
) {
  const name = basename(path);
  const format = snapshotFormat(name);
  const info = await stat(path);
  if (!info.isFile()) throw new Error('请选择快照文件。');
  const bytes = await readFile(path);
  const hash = await contentHash(bytes);
  const owner = owners.get(hash);
  if (owner) {
    if (owner.summary.isDeleted !== 1) return { path, status: 'duplicate', id: owner.id };
    if (owner.remoteOnly)
      throw new Error(`恢复已删除的网页需要原始记录。${downloadMessage(owner.id, options)}`);
    const restored = await documents.edit(owner.id, { kind: 'deleted', value: false });
    owners.set(hash, restored);
    return { path, status: 'restored', id: restored.id };
  }

  const { html, sourceUrl, createdAt } = snapshotHtml(bytes, format);
  const { children } = parseDocument(html);
  const title = DomUtils.getElementsByTagName('title', children, true, 1)[0];
  const url =
    sourceUrl ||
    DomUtils.getElementsByTagName('sr-rd-footer-copywrite', children)
      .flatMap((footer) => DomUtils.getElementsByTagName('a', footer.children))
      .map((anchor) => anchor.attribs.href)
      .find((href) => href && href !== 'http://ksria.com/simpread');
  const saved = await documents.importWebpage(
    {
      title: (title && DomUtils.textContent(title).trim()) || fallbackTitle(name),
      url: url?.trim() ?? '',
      createdAt: createdAt || Math.trunc(info.mtimeMs),
      fileType: format,
      size: bytes.byteLength,
    },
    bytes,
    name,
    mediaTypeForExtension(format),
  );
  owners.set(hash, saved);
  return { path, status: 'imported', id: saved.id };
}

export function registerImport(cli: CAC) {
  cli
    .command('import <...文件>', '导入一个或多个本地网页快照')
    .example('  hamsterbase import ./article.mhtml ./inbox/*.html')
    .action((paths: string[], options: LibraryOptions) =>
      runWithLibrary(options, async (documents) => {
        await documents.sync();
        const owners = collectAssetOwners(await documents.entries());
        const results = [];
        for (const path of paths) {
          try {
            results.push(await importFile(path, documents, owners, options));
          } catch (error) {
            const message = errorMessage(error);
            results.push({ path, status: 'error', error: message });
            console.error(`${path}：${message}`);
            process.exitCode = 1;
          }
        }
        return results;
      }),
    );
}
