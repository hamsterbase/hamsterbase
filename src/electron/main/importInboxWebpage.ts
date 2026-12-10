import { DomUtils, parseDocument } from 'htmlparser2';
import { parseSnapshot } from '@hamsterbase-vendor/snapshot-to-html/parse';
import { contentHash } from '@hamsterbase-vendor/synapse/internal/crypto/hash';
import type { WebpageSnapshotFormat } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import { fallbackTitle, mediaTypeForExtension, snapshotFormat } from '@/core/snapshotFileName';
import type { LibraryDocuments } from '@/services/synapse/common/libraryDocuments';
import { collectAssetOwners } from '@/services/webpage/common/collectAssetOwners';

export class InvalidSnapshotContentError extends Error {}

export interface DirectImportResult {
  readonly status: 'imported' | 'duplicate' | 'restored';
  readonly id: WebpageId;
  readonly format: WebpageSnapshotFormat;
}

export function extractDocumentMetadata(
  name: string,
  bytes: Uint8Array<ArrayBuffer>,
  fallbackUrl?: string,
  strictHtml = false,
) {
  const format = snapshotFormat(name);
  if (strictHtml && format === 'html' && bytes.includes(0)) {
    throw new InvalidSnapshotContentError('Invalid HTML snapshot content');
  }

  let parsed: ReturnType<typeof parseSnapshot>;
  try {
    parsed = parseSnapshot(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      format,
      fallbackUrl,
    );
  } catch (error) {
    if (strictHtml) {
      throw new InvalidSnapshotContentError('Invalid snapshot content', { cause: error });
    }
    throw error;
  }

  const html = parsed.main.data.value;
  if (strictHtml && !html.trim()) {
    throw new InvalidSnapshotContentError('Snapshot content is empty');
  }

  const { children } = parseDocument(html);
  if (strictHtml && format === 'html') {
    const hasElement = Boolean(DomUtils.findOne((node) => node.type === 'tag', children, true));
    if (!hasElement) {
      throw new InvalidSnapshotContentError('Invalid HTML snapshot content');
    }
  }

  const title = DomUtils.getElementsByTagName('title', children, true, 1)[0];
  const url =
    parsed.main.url ||
    DomUtils.getElementsByTagName('sr-rd-footer-copywrite', children)
      .flatMap((footer) => DomUtils.getElementsByTagName('a', footer.children))
      .map((anchor) => anchor.attribs.href)
      .find((href) => href && href !== 'http://ksria.com/simpread');

  return {
    format,
    createdAt: parsed.createdAt,
    title: (title && DomUtils.textContent(title).trim()) || fallbackTitle(name),
    url: url?.trim() ?? '',
  };
}

export async function importInboxWebpage(
  documents: LibraryDocuments,
  owners: ReturnType<typeof collectAssetOwners>,
  name: string,
  lastModified: number,
  bytes: Uint8Array<ArrayBuffer>,
) {
  const hash = await contentHash(bytes);
  const owner = owners.get(hash);
  if (owner) {
    if (owner.summary.isDeleted !== 1) return;
    const restored = await documents.edit(owner.id, { kind: 'deleted', value: false });
    owners.set(hash, restored);
    return restored;
  }

  const meta = extractDocumentMetadata(name, bytes);
  const saved = await documents.importWebpage(
    {
      title: meta.title,
      url: meta.url,
      createdAt: meta.createdAt || Math.trunc(lastModified),
      fileType: meta.format,
      size: bytes.byteLength,
    },
    bytes,
    name,
    mediaTypeForExtension(meta.format),
  );
  owners.set(hash, saved);
  return saved;
}

/** 校验通过 HTTP 接收的快照文件合法性，按内容哈希去重并直接导入资料库。 */
export async function importDirectSnapshot(
  documents: LibraryDocuments,
  name: string,
  bytes: Uint8Array<ArrayBuffer>,
  fallbackUrl?: string,
): Promise<DirectImportResult> {
  const meta = extractDocumentMetadata(name, bytes, fallbackUrl, true);
  const hash = await contentHash(bytes);
  const owners = collectAssetOwners(await documents.entries());
  const owner = owners.get(hash);
  if (owner) {
    if (owner.summary.isDeleted !== 1) {
      await documents.sync({ kind: 'item', id: owner.id });
      return { status: 'duplicate', id: owner.id, format: meta.format };
    }
    const restored = await documents.edit(owner.id, { kind: 'deleted', value: false });
    return { status: 'restored', id: restored.id, format: meta.format };
  }

  const saved = await documents.importWebpage(
    {
      title: meta.title,
      url: meta.url,
      createdAt: meta.createdAt || Date.now(),
      fileType: meta.format,
      size: bytes.byteLength,
    },
    bytes,
    name,
    mediaTypeForExtension(meta.format),
  );
  return { status: 'imported', id: saved.id, format: meta.format };
}
