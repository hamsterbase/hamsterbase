import type { LoroDoc, VersionVector } from 'loro-crdt';

import type { Logger } from '../../shared.js';
import type { Bytes } from '../bytes.js';
import type { DocTarget } from '../loro-docs.js';
import {
  createEmptyDoc,
  encodedVersion,
  exportSnapshot,
  isEmptyVersion,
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

/** 将并行清理限制在一次操作内，重读同一目标前可提前等待。 */
export class HeadCleanup {
  private readonly tasks: Promise<void | { error: unknown }>[] = [];

  add(task: Promise<void>): void {
    // 启动时就接管拒绝，否则下一次 I/O 完成前可能触发 unhandledRejection。
    this.tasks.push(task.catch((error: unknown) => ({ error })));
  }

  async wait(): Promise<void> {
    // 任务都已并行启动。逐个等待会继续读到等待期间追加的任务。
    let firstFailure: { error: unknown } | undefined;
    for (const task of this.tasks) {
      const failure = await task;
      if (failure) firstFailure ??= failure;
    }
    this.tasks.length = 0;
    if (firstFailure) throw firstFailure.error;
  }

  static async run<T>(operation: (cleanup: HeadCleanup) => Promise<T>): Promise<T> {
    const cleanup = new HeadCleanup();
    let result: T;
    try {
      result = await operation(cleanup);
    } catch (error) {
      await cleanup.wait().catch(() => {
        // 清理也失败时保留主流程原始错误。
      });
      throw error;
    }
    await cleanup.wait();
    return result;
  }
}

export interface MergeHeadsOptions {
  readonly target: DocTarget;
  /**
   * 本轮合并独占的内部文档。调用方在 Promise settle 前不得访问或修改该实例；
   * 不可变 Head 写入与清理仍允许多个 merge 任务竞态。
   */
  readonly doc?: LoroDoc;
  readonly localRepository: LocalHeadRepository;
  readonly remoteRepository?: HeadRepository | undefined;
  /** 只读检查合并结果及两侧已验证版本。返回 false 时仅在本地写入和清理。 */
  readonly canPublish?: (
    document: LoroDoc,
    localVersions: readonly VersionVector[],
    remoteVersions: readonly VersionVector[],
  ) => boolean;
  /** 合并结果已在本地落盘，远端尚未收到写请求。 */
  readonly beforeRemoteWrite?: (head: MergedHead) => Promise<void>;
  /** 仅针对本次调用的远端写入/清理前守卫，避免污染同一 Namespace 的其他并发操作。 */
  readonly guardRemoteWrite?: () => Promise<void>;
  /** 调用方可与其他文档的工作重叠旧版本清理，重读本文档和请求结束前必须等完。 */
  readonly pendingCleanup?: HeadCleanup;
  readonly localCandidates?: readonly HeadCandidate[] | undefined;
  readonly remoteCandidates?: readonly HeadCandidate[] | undefined;
  /**
   * 已验证且内容已纳入 doc 的版本。命中候选无需再次读取；调用方必须保证
   * 该集合只与当前独占 doc 配套，并且不得跨同步 request 复用。
   */
  readonly incorporatedVersionHashes?: Set<string> | undefined;
  /** 同一逻辑版本可能有多个物理副本，跨阶段复用校验结果时须按完整 key 区分。 */
  readonly remoteHeadValidity?: Map<string, boolean>;
  /** 记录损坏 Head 隔离和旧 Head 清理失败。 */
  logger?: Logger | undefined;
}

/**
 * 先校验并合并全部可读 Head，再隔离本地损坏副本，以免同名文件阻止幂等写入。
 * 只清理已被成功持久化的合并版本覆盖的候选。
 */
export async function mergeHeads(
  options: MergeHeadsOptions & { readonly doc: LoroDoc },
): Promise<HeadSyncResult> {
  const { versionHash, remoteWritten } = await loadMergedHeads(options);
  return { versionHash, remoteWritten };
}

/** 没有待合并的原文档时，直接接管首个校验通过的快照，避免再次解码同一份内容。 */
export async function loadMergedHeads(
  options: MergeHeadsOptions,
): Promise<HeadSyncResult & { document: LoroDoc }> {
  const { target } = options;
  let doc = options.doc;
  const repositories =
    options.remoteRepository === undefined
      ? [options.localRepository]
      : [options.localRepository, options.remoteRepository];
  const preListed = [options.localCandidates, options.remoteCandidates];
  const initial = doc && encodedVersion(doc);
  const localVersionHash =
    !initial || isEmptyVersion(initial) ? undefined : await versionHashOf(initial);

  const listed = await Promise.all(
    repositories.map((repository, index) => repository.listHeads(target, preListed[index])),
  );
  const { remoteHeadValidity } = options;
  if (listed[1] && remoteHeadValidity?.size) {
    listed[1] = listed[1].filter(({ key }) => remoteHeadValidity.get(key) !== false);
  }
  const snapshots: Bytes[] = [];
  const publication = options.canPublish && {
    check: options.canPublish,
    local: new Map<string, VersionVector>(),
    remote: new Array<VersionVector>(),
  };
  const readHashes = new Set<string>();
  const localSnapshots = new Map<string, Bytes>();
  const unreadableErrors = repositories.map(() => new Map<string, unknown>());
  const missingKeys = repositories.map(() => new Set<string>());
  for (const [index, candidates] of listed.entries()) {
    const repository = repositories[index]!;
    let relisted = false;
    for (const candidate of candidates) {
      const incorporated = options.incorporatedVersionHashes?.has(candidate.versionHash);
      if (index === 0 && incorporated) continue;
      if (index === 1) {
        if (remoteHeadValidity?.get(candidate.key)) continue;
        if (incorporated && !repository.matchesSnapshot) continue;
        const local = localSnapshots.get(candidate.versionHash);
        if (local && candidates.length === 1) {
          // 同一版本可以有不同的快照。无须清理时仍可使用本地副本，清理前须核对物理文件。
          if (!repository.matchesSnapshot || (await repository.matchesSnapshot(candidate, local))) {
            remoteHeadValidity?.set(candidate.key, true);
            // 命中同一快照时不再解码远端，也要保留该版本已发布的证据。
            publication?.remote.push(publication.local.get(candidate.versionHash)!);
            continue;
          }
          if (localSnapshots.size === 1 && !localVersionHash) continue;
        }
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
        // LIST 后另一个请求可能已发布替代版本并清理旧版。每侧至多补列一次，
        // 只追加新 key，后续迭代仍走相同的读取、校验和合并流程。
        if (!relisted) {
          relisted = true;
          const seen = new Set(candidates.map(({ key }) => key));
          for (const next of await repository.listHeads(target)) {
            if (seen.has(next.key)) continue;
            if (index === 1 && remoteHeadValidity?.get(next.key) === false) continue;
            seen.add(next.key);
            candidates.push(next);
          }
        }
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
            `head version hash mismatch: expected ${candidate.versionHash},` +
              ` got ${actualVersionHash}`,
          ),
        );
        continue;
      }
      if (index === 0) {
        localSnapshots.set(candidate.versionHash, snapshot);
        publication?.local.set(candidate.versionHash, candidateDoc.version());
      } else {
        remoteHeadValidity?.set(candidate.key, true);
        publication?.remote.push(candidateDoc.version());
      }
      if (candidate.versionHash !== localVersionHash && !readHashes.has(candidate.versionHash)) {
        if (doc === undefined) doc = candidateDoc;
        else snapshots.push(snapshot);
      }
      readHashes.add(candidate.versionHash);
    }
  }

  doc ??= createEmptyDoc();
  // doc 由本轮独占；version 与 export 之间不存在外部或内部修改。
  for (const snapshot of snapshots) {
    doc.import(snapshot);
  }
  doc.commit();
  const mergedVersionEnc = encodedVersion(doc);

  const unreadableCount = unreadableErrors.reduce((sum, errors) => sum + errors.size, 0);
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
      remoteHeadValidity?.set(key, false);
      options.logger?.warn('unreadable remote head left in place', {
        key,
        error,
      });
    }
  }
  if (isEmptyVersion(mergedVersionEnc)) {
    return { document: doc, versionHash: undefined, remoteWritten: false };
  }

  const mergedVersionHash = await versionHashOf(mergedVersionEnc);
  if (options.incorporatedVersionHashes) {
    for (const hash of readHashes) options.incorporatedVersionHashes.add(hash);
    options.incorporatedVersionHashes.add(mergedVersionHash);
  }
  let remoteWritten = false;
  let merged: MergedHead | undefined;
  const publish = publication?.check(doc, [...publication.local.values()], publication.remote);
  const destinations = publish === false ? [options.localRepository] : repositories;
  for (const [index, repository] of destinations.entries()) {
    if (
      listed[index]!.some(
        (candidate) =>
          candidate.versionHash === mergedVersionHash &&
          !unreadableErrors[index]!.has(candidate.key) &&
          (listed[index]!.length === 1 || !missingKeys[index]!.has(candidate.key)),
      )
    )
      continue;
    merged ??= {
      snapshot: exportSnapshot(doc),
      versionEnc: mergedVersionEnc,
      versionHash: mergedVersionHash,
    };
    if (index === 1 && options.guardRemoteWrite) {
      await options.guardRemoteWrite();
    }
    if (index === 1 && options.beforeRemoteWrite) {
      await options.beforeRemoteWrite(merged);
    }
    const key = await repository.writeHead(target, merged);
    if (index === 1) {
      remoteWritten = true;
      if (key !== undefined) remoteHeadValidity?.set(key, true);
    }
  }

  const hasRemoteCleanup =
    destinations.length > 1 &&
    listed[1]!.some(
      (candidate) =>
        candidate.versionHash !== mergedVersionHash &&
        !missingKeys[1]!.has(candidate.key) &&
        !unreadableErrors[1]!.has(candidate.key),
    );
  if (hasRemoteCleanup && options.guardRemoteWrite) {
    await options.guardRemoteWrite();
  }

  // 仅清理已经持久化合并结果的目标端，延后发布时不删除任何远端副本。
  const cleanup = async () => {
    for (const [index, repository] of destinations.entries()) {
      for (const candidate of listed[index]!) {
        if (
          candidate.versionHash === mergedVersionHash ||
          missingKeys[index]!.has(candidate.key) ||
          unreadableErrors[index]!.has(candidate.key)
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
  };
  if (options.pendingCleanup) options.pendingCleanup.add(cleanup());
  else await cleanup();
  return { document: doc, versionHash: mergedVersionHash, remoteWritten };
}
