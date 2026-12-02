import type { LoroDoc } from 'loro-crdt';

import type { Logger } from '../../shared.js';
import type { Bytes } from '../bytes.js';
import type { DocTarget } from '../loro-docs.js';
import {
  encodedVersion,
  exportSnapshot,
  isEmptyVersion,
  sameVersion,
  validateSnapshot,
  versionHashOf,
} from '../loro-docs.js';
import type {
  HeadCandidate,
  HeadRepository,
  LocalHeadRepository,
  MergedHead,
} from '../repositories/index.js';
import { CorruptHeadError } from '../repositories/index.js';
import type { HeadSyncResult } from './types.js';

export interface MergeHeadsOptions {
  readonly target: DocTarget;
  /**
   * 本轮合并独占的内部文档。调用方在 Promise settle 前不得访问或修改该实例；
   * 不可变 Head 写入与清理仍允许多个 merge 任务竞态。
   */
  readonly doc: LoroDoc;
  readonly localRepository: LocalHeadRepository;
  readonly remoteRepository?: HeadRepository | undefined;
  readonly localCandidates?: readonly HeadCandidate[] | undefined;
  readonly remoteCandidates?: readonly HeadCandidate[] | undefined;
  /**
   * 已验证且内容已纳入 doc 的版本。命中候选无需再次读取；调用方必须保证
   * 该集合只与当前独占 doc 配套，并且不得跨同步 request 复用。
   */
  readonly incorporatedVersionHashes?: ReadonlySet<string> | undefined;
  /** 记录损坏 Head 隔离和旧 Head 清理失败。 */
  logger?: Logger | undefined;
}

/**
 * 本地与远端单文档 Head 合并：
 *
 * 1. 列出全部 repository 的候选（任一 list 失败整轮中止）；
 * 2. 逐个读取本地候选，校验 Loro 可解析性，并重算 versionHash 与 key
 *    元数据比较。已由调用方纳入独占 doc 的版本，以及远端候选命中的本轮
 *    已验证本地 versionHash，均跳过重复读取；其余远端候选执行相同校验，
 *    Repository 还可校验自身的存储元数据（如远端 contentHash）。确定性
 *    损坏记录后跳过；任一 I/O、解密或权限错误整轮中止。此阶段不触碰
 *    canonical 文档；
 * 3. 在独占文档中导入全部快照、提交并读取合并版本。稳态
 *    （无导入、版本未变、两边都持有该版本）不导出 snapshot，也不重复写入；
 *    确需发布时才导出合并 snapshot；
 * 4. 隔离本地的全部损坏候选（隔离失败整轮中止）。隔离先于写入：
 *    本地 Head 文件名只含 versionHash，损坏文件可能恰好占用合并结果的
 *    目标名，幂等写入会跳过已存在文件，必须先移走才能写入完好的合并 Head。
 *    远端不可读候选可能由更新版本写入，只记录告警，原样保留、不导入；
 * 5. 按本地、远端顺序写入导出的合并结果（已含同版本候选的一侧跳过；写失败
 *    整轮中止，远端不写、两边都不删）；
 * 6. 两边各自删除 versionHash 不等于合并版本的精确候选——它们要么
 *    已被导入、要么等于合并前的本地版本，操作都被合并结果包含；写入成功
 *    先于删除，因此两边始终覆盖各自曾拥有的全部操作。删除只是空间回收，
 *    I/O 失败记录告警但不掩盖已经成功的发布，下轮继续尝试清理。
 *
 * 空文档且无候选时不写入任何内容。
 */
export async function mergeHeads(
  options: MergeHeadsOptions,
): Promise<HeadSyncResult> {
  const { doc, target } = options;
  const repositories = options.remoteRepository === undefined
    ? [options.localRepository]
    : [options.localRepository, options.remoteRepository];
  const preListed = [options.localCandidates, options.remoteCandidates];
  const localVersionEnc = encodedVersion(doc);
  const localVersionHash = await versionHashOf(localVersionEnc);

  const listed: HeadCandidate[][] = [];
  for (const [index, repository] of repositories.entries()) {
    listed.push(await repository.listHeads(target, preListed[index]));
  }
  const snapshots: Bytes[] = [];
  const readHashes = new Set<string>();
  const validatedLocalHashes = new Set<string>();
  const unreadableErrors = repositories.map(() => new Map<string, unknown>());
  const missingKeys = repositories.map(() => new Set<string>());
  for (const [index, candidates] of listed.entries()) {
    const repository = repositories[index]!;
    for (const candidate of candidates) {
      if (options.incorporatedVersionHashes?.has(candidate.versionHash)) {
        continue;
      }
      if (
        index === 1
        && validatedLocalHashes.has(candidate.versionHash)
      ) {
        continue;
      }
      let snapshot: Bytes | undefined;
      try {
        snapshot = await repository.readHead(candidate);
      } catch (error) {
        if (!(error instanceof CorruptHeadError)) {
          throw error;
        }
        unreadableErrors[index]!.set(candidate.key, error.cause ?? error);
        continue;
      }
      if (snapshot === undefined) {
        missingKeys[index]!.add(candidate.key);
        continue;
      }
      let candidateDoc: LoroDoc;
      try {
        candidateDoc = validateSnapshot(snapshot);
      } catch (error) {
        unreadableErrors[index]!.set(candidate.key, error);
        continue;
      }
      const candidateVersionEnc = encodedVersion(candidateDoc);
      const actualVersionHash = await versionHashOf(candidateVersionEnc);
      if (actualVersionHash !== candidate.versionHash) {
        unreadableErrors[index]!.set(
          candidate.key,
          new Error(
            `head version hash mismatch: expected ${candidate.versionHash},`
            + ` got ${actualVersionHash}`,
          ),
        );
        continue;
      }
      if (index === 0) {
        validatedLocalHashes.add(candidate.versionHash);
      }
      if (
        candidate.versionHash !== localVersionHash
        && !readHashes.has(candidate.versionHash)
      ) {
        snapshots.push(snapshot);
      }
      readHashes.add(candidate.versionHash);
    }
  }

  const holdsLocalVersion = (index: number): boolean =>
    listed[index]!.some(
      (candidate) =>
        candidate.versionHash === localVersionHash
        && !unreadableErrors[index]!.has(candidate.key)
        && !missingKeys[index]!.has(candidate.key),
    );

  // doc 由本轮独占；version 与 export 之间不存在外部或内部修改。
  for (const snapshot of snapshots) {
    doc.import(snapshot);
  }
  doc.commit();
  const mergedVersionEnc = encodedVersion(doc);
  const steadyState =
    snapshots.length === 0
    && sameVersion(mergedVersionEnc, localVersionEnc)
    && repositories.every((_, index) => holdsLocalVersion(index));
  const needsPublish =
    !steadyState && !isEmptyVersion(mergedVersionEnc);
  const mergedSnapshot = needsPublish ? exportSnapshot(doc) : undefined;

  const unreadableCount = unreadableErrors.reduce(
    (sum, errors) => sum + errors.size,
    0,
  );
  if (unreadableCount > 0) {
    for (const candidate of listed[0]!) {
      const error = unreadableErrors[0]!.get(candidate.key);
      if (error === undefined) {
        continue;
      }
      await options.localRepository.quarantineHead(candidate);
      options.logger?.warn('unreadable head quarantined', {
        repository: 'local',
        key: candidate.key,
        error,
      });
    }
    for (const [key, error] of unreadableErrors[1] ?? []) {
      options.logger?.warn('unreadable remote head left in place', {
        key,
        error,
      });
    }
  }
  if (isEmptyVersion(mergedVersionEnc)) {
    return { versionHash: undefined, remoteWritten: false };
  }

  const mergedVersionHash = await versionHashOf(mergedVersionEnc);
  let remoteWritten = false;
  if (mergedSnapshot !== undefined) {
    const merged: MergedHead = {
      snapshot: mergedSnapshot,
      versionEnc: mergedVersionEnc,
      versionHash: mergedVersionHash,
    };
    for (const [index, repository] of repositories.entries()) {
      // 不可读候选即使名字与合并版本相同也不算「已持有」：本地的已被隔离
      // 移走，远端的原样保留；两者都必须重新写入完好的合并 Head。
      if (
        listed[index]!.some((candidate) =>
          candidate.versionHash === mergedVersionHash
          && !unreadableErrors[index]!.has(candidate.key),
        )
      ) {
        continue;
      }
      await repository.writeHead(target, merged);
      if (index === 1) {
        remoteWritten = true;
      }
    }
  }

  for (const [index, repository] of repositories.entries()) {
    for (const candidate of listed[index]!) {
      if (
        candidate.versionHash === mergedVersionHash
        || unreadableErrors[index]!.has(candidate.key)
      ) {
        continue;
      }
      try {
        await repository.deleteHead(candidate);
      } catch (error) {
        options.logger?.warn('head cleanup failed', {
          repository: index === 0 ? 'local' : 'remote',
          key: candidate.key,
          error,
        });
      }
    }
  }
  return { versionHash: mergedVersionHash, remoteWritten };
}
