import { webpageId } from '@hamsterbase/domain';
import type { CAC } from 'cac';
import { libraryDirectory, type LibraryOptions } from '../../library';

export function registerSync(cli: CAC) {
  cli
    .command('sync [...范围]', '同步 S3 目录与本地修改，或按网页 ID 同步正文')
    .option('--id <网页ID>', '双向同步一篇网页及其快照')
    .example('  hamsterbase sync full')
    .example('  hamsterbase sync --id <网页ID>')
    .action(async (scope: string[], options: LibraryOptions & { id?: string }) => {
      const full = scope.length === 1 && scope[0] === 'full' && options.id === undefined;
      const single = scope.length === 0 && typeof options.id === 'string';
      if (!full && !single) throw new Error('请使用 sync full 或 sync --id <网页ID>。');
      const id = single ? webpageId(options.id!) : undefined;
      const { syncFolder } = await import('../../folder/syncFolder');
      const result = await syncFolder(libraryDirectory(options), id);
      console.log(JSON.stringify(result, null, 2));
    });
}
