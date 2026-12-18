import { webpageId } from '@hamsterbase/domain';
import type { CAC } from 'cac';
import { readLocalSnapshot, runWithLibrary, type LibraryOptions } from '../../library';

export function registerRead(cli: CAC) {
  cli.command('read <网页ID>', '读取快照正文文本').action((id: string, options: LibraryOptions) => {
    const pageId = webpageId(id);
    return runWithLibrary(options, async (documents) => {
      const snapshot = await readLocalSnapshot(documents, pageId, true, options);
      const { snapshotText } = await import('./snapshotText');
      return { id: pageId, text: snapshotText(snapshot) };
    });
  });
}
