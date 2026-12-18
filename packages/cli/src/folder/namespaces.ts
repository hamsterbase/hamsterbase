import { s3ConnectionConfigSchema } from '@hamsterbase/library';
import type { inspectFolder } from '@hamsterbase/library/node';

export async function readFolderConnection(source: Awaited<ReturnType<typeof inspectFolder>>) {
  const data = await source.fs.readFile(source.folder + '/s3.json');
  if (data) return s3ConnectionConfigSchema.parse(JSON.parse(new TextDecoder().decode(data)));
}
