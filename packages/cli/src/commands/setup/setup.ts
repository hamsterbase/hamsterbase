import type { CAC } from 'cac';
import { libraryDirectory, type LibraryOptions } from '../../library';

export function registerSetup(cli: CAC) {
  cli
    .command('setup', '在本机浏览器配置空文件夹，新建或恢复 S3 资料库')
    .action(async (options: LibraryOptions) => {
      const { serveFolderSetup } = await import('./setupServer');
      console.log(JSON.stringify(await serveFolderSetup(libraryDirectory(options)), null, 2));
    });
}
