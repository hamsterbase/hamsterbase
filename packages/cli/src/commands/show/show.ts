import type { CAC } from 'cac';
import { webpageId } from '@/core/domainTypes';
import { catalogEntry } from '@/services/synapse/common/libraryDocuments';
import { runWithLibrary, type LibraryOptions } from '../../library';

export function registerShow(cli: CAC) {
  cli
    .command('show <网页ID>', '查看网页元数据、批注和阅读进度')
    .action((id: string, options: LibraryOptions) => {
      const pageId = webpageId(id);
      return runWithLibrary(options, async (documents) => {
        const info = await documents.readWebpageInfo(pageId);
        return {
          ...catalogEntry(info),
          isDeleted: info.summary.isDeleted === 1,
          annotations: info.annotations,
          readingProgress: info.readingProgress,
        };
      });
    });
}
