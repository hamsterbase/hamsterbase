import { taskpool, util } from '@kit.ArkTS';
import { common } from '@kit.AbilityKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import search from 'libhamstersearch.so';

@Concurrent
function query(path: string, dictionary: string, sql: string, input: string): string {
  return search.execute(path, dictionary, sql, input);
}

export class LocalSearch {
  private context: common.UIAbilityContext;
  private commands?: Record<string, string[]>;
  private dictionary?: Promise<string>;

  constructor(context: common.UIAbilityContext) {
    this.context = context;
  }

  private async unpackDictionary(): Promise<string> {
    const path = this.context.filesDir + '/jieba-v0.7.1';
    if (fs.accessSync(path)) return path;
    const staging = path + '-' + util.generateRandomUUID();
    await fs.mkdir(staging);
    try {
      for (const name of await this.context.resourceManager.getRawFileList('search/dict')) {
        const bytes = await this.context.resourceManager.getRawFileContent('search/dict/' + name);
        const file = await fs.open(staging + '/' + name, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY);
        try {
          let offset = 0;
          while (offset < bytes.length) {
            const count = await fs.write(file.fd, bytes.buffer.slice(bytes.byteOffset + offset, bytes.byteOffset + bytes.length));
            if (!count) throw new Error('Incomplete dictionary');
            offset += count;
          }
        } finally { await fs.close(file); }
      }
      await fs.rename(staging, path);
    } finally {
      if (fs.accessSync(staging)) await fs.rmdir(staging);
    }
    return path;
  }

  async run(libraryId: string, op: string, input: string): Promise<string> {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(libraryId) ||
      !['list', 'remove', 'put', 'meta', 'find'].includes(op)) throw new Error('Invalid search request');
    if (!this.commands) {
      const bytes = await this.context.resourceManager.getRawFileContent('search/commands.json');
      this.commands = JSON.parse(util.TextDecoder.create().decodeWithStream(bytes)) as Record<string, string[]>;
    }
    const directory = this.context.filesDir + '/hamsterbase/replicas/' + libraryId;
    if (!fs.accessSync(directory)) await fs.mkdir(directory, true);
    let dict = '';
    if (op === 'find') {
      if (!this.dictionary) this.dictionary = this.unpackDictionary();
      try { dict = await this.dictionary; } catch (error) { this.dictionary = undefined; throw error as Error; }
    }
    const sql = this.commands['schema'].concat(['BEGIN'], this.commands[op], ['COMMIT']).join(';');
    const rows = await taskpool.execute(query, directory + '/search-v1.sqlite', dict, sql, input) as string;
    return JSON.stringify({ rows });
  }
}
