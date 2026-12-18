import { webpageId } from '@hamsterbase/domain';
import { open, rm } from 'node:fs/promises';
import type { CAC } from 'cac';
import { readLocalSnapshot, runWithLibrary, type LibraryOptions } from '../../library';

export function registerExport(cli: CAC) {
  cli
    .command('export <网页ID> <新文件路径>', '将原始快照写入新文件')
    .action((id: string, output: string, options: LibraryOptions) => {
      const pageId = webpageId(id);
      return runWithLibrary(options, async (documents) => {
        const snapshot = await readLocalSnapshot(documents, pageId, false, options);
        const file = await open(output, 'wx', 0o600);
        try {
          await file.writeFile(snapshot.bytes);
        } catch (error) {
          await rm(output, { force: true });
          throw error;
        } finally {
          await file.close();
        }
        return { path: output, mediaType: snapshot.mediaType, size: snapshot.bytes.length };
      });
    });
}
