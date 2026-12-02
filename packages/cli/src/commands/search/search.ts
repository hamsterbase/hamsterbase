import type { CAC } from 'cac';
import { WebpageSearchIndex } from '@/core/webpageSearch';
import { catalogEntries, runWithLibrary, type LibraryOptions } from '../../library';

export function registerSearch(cli: CAC) {
  cli
    .command('search <关键词>', '按标题、域名、网址和标签搜索网页')
    .action((query: string, options: LibraryOptions) =>
      runWithLibrary(options, async (documents) => {
        const entries = await catalogEntries(documents);
        return new WebpageSearchIndex(entries).search(query, entries.length);
      }),
    );
}
