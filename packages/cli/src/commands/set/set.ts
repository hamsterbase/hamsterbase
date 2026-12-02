import type { CAC } from 'cac';
import { webpageId } from '@/core/domainTypes';
import { normalizeHttpUrlInput } from '@/core/webpageUrl';
import { catalogEntry, type WebpageEdit } from '@/services/synapse/common/libraryDocuments';
import { runWithLibrary, type LibraryOptions } from '../../library';

function fieldEdit(field: string, input: string): WebpageEdit {
  const value = input.trim();
  switch (field) {
    case 'title':
      if (!value) throw new Error('标题不能为空。');
      return { kind: field, value };
    case 'url': {
      const url = value ? normalizeHttpUrlInput(value) : '';
      if (url === undefined) throw new Error('请输入有效的 HTTP 或 HTTPS 网址。');
      return { kind: field, value: url };
    }
    case 'read':
    case 'favorite':
      if (value !== 'true' && value !== 'false') throw new Error('状态值应为 true 或 false。');
      return { kind: field, value: value === 'true' };
    default:
      throw new Error('可设置的字段为 title、url、read 和 favorite。');
  }
}

export function registerSet(cli: CAC) {
  cli
    .command('set <网页ID> <title|url|read|favorite> <值>', '修改标题、网址、已读或收藏状态')
    .example('  hamsterbase set "$id" title "新标题"')
    .example('  hamsterbase set "$id" favorite true')
    .action((id: string, field: string, input: string, options: LibraryOptions) => {
      const pageId = webpageId(id);
      const change = fieldEdit(field, input);
      return runWithLibrary(options, async (documents) =>
        catalogEntry(await documents.edit(pageId, change)),
      );
    });
}
