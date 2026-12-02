/**
 * 小型不可变记录（Loro Heads）的本地 KV 存储。
 * 每个操作各自原子发布：put 成功前不得暴露部分内容，delete 幂等。不提供跨操作
 * 原子性或串行化。具体实现可以有更强保证；通用契约不承诺突然断电后的持久性
 * 或写序。不可变同 key 写入及幂等删除必须能容忍并发调用。
 */
export interface LocalRecordStore {
  get(key: string): Promise<Uint8Array | undefined>;
  /**
   * 按 key 顺序列出一个目录中的直接记录和子目录，只列 key、不读取
   * 内容、不递归。子目录 key 以 `/` 结尾；即使存储引擎没有显式目录，
   * 也必须从后代记录 key 推导直接子目录。
   * 同步稳态判定的热路径：实现不得为列举读取记录内容。
   * directory 为空字符串（根目录）或以 `/` 结尾的逻辑 key 目录。
   * namePrefix 可选地限制直接项的名称前缀；有索引的实现应下推该条件。
   */
  readdir(
    directory: string,
    namePrefix?: string,
  ): Promise<readonly string[]>;
  put(key: string, value: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}

/** 文件系统、IndexedDB 等本地实现需要满足的环境无关接口。 */
export interface LocalBackend {
  readonly records: LocalRecordStore;
  dispose(): Promise<void>;
}
