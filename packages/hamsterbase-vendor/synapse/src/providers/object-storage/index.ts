export interface ObjectStorageGetOptions {
  /**
   * 绕过旧缓存并直接确认当前远端状态。用于存在性会发生变化、不能接受缓存
   * 404 的对象；Provider 可以让成功结果刷新其缓存。
   */
  readonly fresh?: boolean;
}

export interface ObjectStorage {
  get(
    key: string,
    options?: ObjectStorageGetOptions,
  ): Promise<Uint8Array | undefined>;

  /**
   * 原子发布完整对象；目标已存在时允许替换。
   *
   * Promise 成功时，完整 body 必须已经发布，调用方不得观察到部分对象。
   * 并发写入同一 key 时最终保留的物理表示不确定；同一 key 必须始终表示
   * 同一个逻辑文件，Provider 可以继续返回此前缓存的完整物理表示，调用方
   * 不得依赖覆盖写实现内容版本更新。
   *
   * 此方法只保证远端密文字节完整；解密与认证由 Library 完成。Head 会另外校验
   * contentHash；Asset 读取信任 AssetRef 和通过认证的 chunk，不重新计算 Hash。
   */
  put(key: string, bytes: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  /**
   * 按 key 顺序读取一个目录中的直接对象，不递归读取子目录。
   * directory 为空字符串（根目录）或以 `/` 结尾的逻辑 key 目录。
   * namePrefix 可选地限制直接对象的文件名前缀；实现应尽可能下推到
   * 存储引擎（例如 S3 ListObjectsV2 Prefix），而不是先返回整个目录。
   */
  readdir(
    directory: string,
    namePrefix?: string,
  ): Promise<readonly string[]>;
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
