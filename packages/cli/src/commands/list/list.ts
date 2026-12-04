import type { CAC } from 'cac';
import type { CatalogEntry } from '@/core/documentModels';
import { evaluateSmartView } from '@/core/filter/evaluateSmartView';
import { isToRead } from '@/core/filter/webpageRules';
import { DEFAULT_WEBPAGE_SORT, normalizeWebpageSort, sortCatalogEntries } from '@/core/webpageSort';
import type { ViewData } from '@/services/synapse/common/libraryDocuments';
import { catalogEntries, runWithLibrary, type LibraryOptions } from '../../library';

export function registerList(cli: CAC) {
  cli
    .command('list', '按资料库的排序列出网页和本机下载状态')
    .option('--view <ID>', '按 all、unread（待读）、favorites 或智能视图 ID 筛选')
    .action((options: LibraryOptions & { view?: string | number }) =>
      runWithLibrary(options, async (documents) => {
        const entries = await catalogEntries(documents);
        const selected = selectView(
          entries,
          await documents.views(),
          String(options.view ?? 'all'),
        );
        return selected.map((entry) => ({ ...entry, downloaded: !entry.remoteOnly }));
      }),
    );
}

function selectView(entries: CatalogEntry[], data: ViewData, id: string) {
  if (id === 'all' || id === 'unread' || id === 'favorites') {
    const filtered =
      id === 'all'
        ? entries
        : entries.filter((page) => (id === 'unread' ? isToRead(page) : page.isFavorite));
    return sortCatalogEntries(filtered, data.builtinSorts[id] ?? DEFAULT_WEBPAGE_SORT);
  }
  const view = data.views.find((entry) => entry.id === id);
  if (!view) throw new Error(`找不到视图「${id}」。`);
  const matches = evaluateSmartView(view, entries);
  if (matches.status === 'unsupported-version')
    throw new Error('此智能视图需要更新版本的 HamsterBase。');
  if (matches.ruleError) throw new Error(matches.ruleError);
  return sortCatalogEntries(
    matches.items,
    normalizeWebpageSort({ field: view.sortBy, direction: view.sortOrder }),
  );
}
