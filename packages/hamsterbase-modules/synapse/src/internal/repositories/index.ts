import type { Bytes } from '../bytes.js';
import type { DocTarget, DocumentVersion } from '../loro-docs.js';

export interface HeadCandidate {
  readonly key: string;
  readonly versionHash: string;
}

export interface MergedHead extends DocumentVersion {
  readonly versionHash: string;
}

/** Repository 在已读取完整对象后发现的确定性内容损坏。 */
export class CorruptHeadError extends Error {
  constructor(key: string, cause: unknown) {
    super(`corrupt head: ${key}`, { cause });
    this.name = 'CorruptHeadError';
  }
}

/** Head 同步依赖的存储边界；具体 key 编解码属于实现。 */
export interface HeadRepository {
  listHeads(target: DocTarget, preListed?: readonly HeadCandidate[]): Promise<HeadCandidate[]>;
  readHead(candidate: HeadCandidate): Promise<Bytes | undefined>;
  matchesSnapshot?(candidate: HeadCandidate, snapshot: Bytes): Promise<boolean>;
  /** 远端返回实际写入的 key，供本轮再次合并目录时复用。 */
  writeHead(target: DocTarget, head: MergedHead): Promise<string | void>;
  deleteHead(candidate: HeadCandidate): Promise<void>;
}

/** 只有设备本地的 Head 允许隔离；远端对象可能来自更新版本，不得移动或删除。 */
export interface LocalHeadRepository extends HeadRepository {
  quarantineHead(candidate: HeadCandidate): Promise<void>;
}
