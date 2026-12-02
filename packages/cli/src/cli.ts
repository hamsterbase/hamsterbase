import { cac } from 'cac';
import { configMessages } from '@/base/locales/common/messages';
import { errorMessage } from '@/base/utils/error';
import { registerExport } from './commands/export/export';
import { registerImport } from './commands/import/import';
import { registerList } from './commands/list/list';
import { registerRead } from './commands/read/read';
import { registerSearch } from './commands/search/search';
import { registerSet } from './commands/set/set';
import { registerSetup } from './commands/setup/setup';
import { registerShow } from './commands/show/show';
import { registerSync } from './commands/sync/sync';
import { registerTag } from './commands/tag/tag';

async function main() {
  configMessages('zh-CN');
  const cli = cac('hamsterbase')
    .usage('[--library <资料库文件夹>] <命令>')
    .option('-l, --library <目录>', '文件夹资料库路径，默认取 HAMSTERBASE_LIBRARY')
    .help();
  registerSetup(cli);
  registerSync(cli);
  registerImport(cli);
  registerList(cli);
  registerSearch(cli);
  registerShow(cli);
  registerRead(cli);
  registerExport(cli);
  registerSet(cli);
  registerTag(cli);

  if (process.argv.length === 2) return cli.outputHelp();
  const { args, options } = cli.parse(process.argv, { run: false });
  if (options.help) return;
  if (!cli.matchedCommand) {
    cli.globalCommand.checkUnknownOptions();
    throw new Error(
      args[0]
        ? `未知命令「${args[0]}」。请运行 hamsterbase --help 查看用法。`
        : '请运行 hamsterbase --help 选择命令。',
    );
  }
  // CAC 将 -- 后的参数单列，作为原文传给命令可保留以连字符开头的标签、标题等。
  cli.args = [...args, ...options['--']];
  await cli.runMatchedCommand();
}

void main().catch((error: unknown) => {
  console.error(errorMessage(error));
  process.exitCode = 1;
});
