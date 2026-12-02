// 每个桌面进程共用一条后台队列，避免多窗口各加载一份结巴词典。
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const { mkdirSync, openSync, closeSync, readFileSync } = require('node:fs');
const path = require('node:path');
const commands = JSON.parse(
  readFileSync(path.join(workerData, 'search-data/commands.json'), 'utf8'),
);
const libraryNames = { darwin: 'libsimple.dylib', linux: 'libsimple.so', win32: 'simple.dll' };
const extension = path.join(
  workerData,
  'desktop',
  process.platform + '-' + process.arch,
  libraryNames[process.platform],
);
const dict = path.join(workerData, 'search-data/dict');
// 保持扩展在工作线程中驻留，关闭资料库连接后仍复用已经初始化的结巴。
const extensionHost = new DatabaseSync(':memory:', { allowExtension: true });
extensionHost.loadExtension(extension);
extensionHost.enableLoadExtension(false);
parentPort.on('message', ({ ticket, directory, request }) => {
  let db;
  try {
    const { op } = request;
    if (op === 'schema' || !Object.hasOwn(commands, op)) throw new Error('未知搜索操作');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const database = path.join(directory, 'search-v1.sqlite');
    // SQLite 索引保存抽取后的正文，初次创建时只允许当前用户读取。
    closeSync(openSync(database, 'a', 0o600));
    db = new DatabaseSync(database, { allowExtension: true });
    db.loadExtension(extension);
    db.enableLoadExtension(false);
    db.exec('PRAGMA busy_timeout=3000');
    for (const sql of commands.schema) db.exec(sql);
    if (op === 'find') db.prepare('SELECT jieba_dict(?)').get(dict);
    const input = JSON.stringify(op === 'remove' ? request.ids : request);
    db.exec('BEGIN');
    let rows = [];
    for (const sql of commands[op]) {
      const statement = db.prepare(sql);
      // node:sqlite 的编号参数按名称绑定，list 没有参数。
      const bindings = sql.includes('?1') ? [{ 1: input }] : [];
      if (statement.columns().length) {
        statement.setReturnArrays(true);
        rows = JSON.parse(statement.get(...bindings)[0]);
      } else statement.run(...bindings);
    }
    db.exec('COMMIT');
    parentPort.postMessage({ ticket, rows });
  } catch (error) {
    parentPort.postMessage({ ticket, error: error.message });
  } finally {
    db?.close();
  }
});
