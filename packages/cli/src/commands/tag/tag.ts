import { catalogEntry, webpageId } from '@hamsterbase/domain';
import type { CAC } from 'cac';
import { runWithLibrary, type LibraryOptions } from '../../library';

export function registerTag(cli: CAC) {
  cli
    .command('tag <网页ID> <add|remove> <标签>', '增加或移除一个标签')
    .action((id: string, action: string, input: string, options: LibraryOptions) => {
      const pageId = webpageId(id);
      if (action !== 'add' && action !== 'remove') throw new Error('标签操作应为 add 或 remove。');
      const value = input.trim();
      if (!value) throw new Error('标签不能为空。');
      return runWithLibrary(
        options,
        async (documents) =>
          catalogEntry(
            await documents.edit(pageId, {
              kind: action === 'add' ? 'addTag' : 'removeTag',
              value,
            }),
          ),
        'write',
      );
    });
}
