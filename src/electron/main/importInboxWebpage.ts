import { DomUtils, parseDocument } from 'htmlparser2';
import { parseSnapshot } from '@hamsterbase-vendor/snapshot-to-html/parse';
import { contentHash } from '@hamsterbase-vendor/synapse/internal/crypto/hash';
import { fallbackTitle, mediaTypeForExtension, snapshotFormat } from '@/core/snapshotFileName';
import type { LibraryDocuments } from '@/services/synapse/common/libraryDocuments';
import type { collectAssetOwners } from '@/services/webpage/common/collectAssetOwners';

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

  const format = snapshotFormat(name);
  const { main, createdAt } = parseSnapshot(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    format,
  );
  const { children } = parseDocument(main.data.value);
  const title = DomUtils.getElementsByTagName('title', children, true, 1)[0];
  const url =
    main.url ||
    DomUtils.getElementsByTagName('sr-rd-footer-copywrite', children)
      .flatMap((footer) => DomUtils.getElementsByTagName('a', footer.children))
      .map((anchor) => anchor.attribs.href)
      .find((href) => href && href !== 'http://ksria.com/simpread');
  const saved = await documents.importWebpage(
    {
      title: (title && DomUtils.textContent(title).trim()) || fallbackTitle(name),
      url: url?.trim() ?? '',
      createdAt: createdAt || Math.trunc(lastModified),
      fileType: format,
      size: bytes.byteLength,
    },
    bytes,
    name,
    mediaTypeForExtension(format),
  );
  owners.set(hash, saved);
  return saved;
}
