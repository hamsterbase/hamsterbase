export interface ObjectStorageGetOptions {
  /**
   * 绕过旧缓存并直接确认当前远端状态。用于存在性会发生变化、不能接受缓存
   * 404 的对象；Provider 可以让成功结果刷新其缓存。
   */
  readonly fresh?: boolean;
}

export interface ObjectStorage {
  get(key: string, options?: ObjectStorageGetOptions): Promise<Uint8Array | undefined>;

  /**
   * 原子发布完整对象；目标已存在时允许替换。
   *
   * Promise 成功时，完整 body 必须已经发布，调用方不得观察到部分对象。
   * 并发写入同一 key 时最终保留的物理表示不确定；同一 key 必须始终表示
   * 同一个逻辑文件，Provider 可以继续返回此前缓存的完整物理表示，调用方
   * 不得依赖覆盖写实现内容版本更新。
   *
   * 此方法只保证远端密文字节完整。Library 负责解密、认证并校验 Head 和附件分块的内容地址。
   */
  put(key: string, bytes: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  /**
   * 按 key 顺序读取一个目录中的直接对象，不递归读取子目录。
   * directory 为空字符串（根目录）或以 `/` 结尾的逻辑 key 目录。
   * namePrefix 可选地限制直接对象的文件名前缀；实现应尽可能下推到
   * 存储引擎（例如 S3 ListObjectsV2 Prefix），而不是先返回整个目录。
   */
  readdir(directory: string, namePrefix?: string): Promise<readonly string[]>;
  /** 作为删除确认的来源时，列举直接子目录的完整 key（以 / 结尾），以发现尚未进入目录的正文。 */
  listDirectories?(directory: string): Promise<readonly string[]>;
  /** 可选提示：预解析这批 key 的远端定位信息（如 Drive fileId），不下载对象正文。 */
  prefetchKeys?(keys: readonly string[]): Promise<void>;
}

const PROBE_DIRECTORY = '__hamsterbase_probe__/';

/**
 * 使用一次性对象确认存储具备读取、写入和删除能力。
 *
 * 调用方只应在显式配置存储时执行；Library 打开与日常启动不得隐式探测远端。
 */
export async function probeObjectStorage(storage: ObjectStorage): Promise<void> {
  const key = `${PROBE_DIRECTORY}${crypto.randomUUID()}`;
  const existing = await storage.get(key, { fresh: true });
  if (existing !== undefined) {
    throw new Error('object storage probe key already exists');
  }
  await storage.put(key, crypto.getRandomValues(new Uint8Array(16)));
  await storage.delete(key);
}
