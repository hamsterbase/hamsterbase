import { openLibrary, type LocalBackend, type ObjectStorage } from '@hamsterbase-vendor/synapse';
import { SNAPSHOT_GZIP_MEDIA_TYPES } from '@/core/storageConnection';
import { s3ConnectionConfigSchema } from '@/core/s3ConnectionConfigSchema';
import type { inspectFolder } from '@/electron/main/folderConfig';

export async function openWebpages(
  source: Awaited<ReturnType<typeof inspectFolder>>,
  local: LocalBackend,
  remote: ObjectStorage = source.remote,
) {
  const library = await openLibrary({
    providers: { local, remote },
    recoveryPhrase: source.config.recoveryPhrase,
    gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
  });
  return library.openNamespace('webpages');
}

export async function readFolderConnection(source: Awaited<ReturnType<typeof inspectFolder>>) {
  const data = await source.fs.readFile(source.folder + '/s3.json');
  if (data) return s3ConnectionConfigSchema.parse(JSON.parse(new TextDecoder().decode(data)));
}
