import type { LoroDoc } from 'loro-crdt';

import type { CatalogGroup } from '../../namespace.js';
import type { LocalBackend } from '../../providers/local-backend/index.js';
import type { ItemId, Logger } from '../../shared.js';

import type { Bytes } from '../bytes.js';
import { asBytes, utf8 } from '../bytes.js';
import { CatalogDocument } from '../models/catalog.js';
import type {
  HeadCandidate,
  HeadRepository,
  MergedHead,
} from './index.js';
import { CorruptHeadError } from './index.js';
import { mergeHeads } from '../head-sync/index.js';
import type { DocTarget } from '../loro-docs.js';
import {
  createEmptyDoc,
  documentVersion,
  encodedVersion,
  isEmptyVersion,
  validateSnapshot,
  versionHashOf,
} from '../loro-docs.js';
import { itemIdSchema, itemSyncAckSchema } from '../schemas.js';
import { LocalKeys } from '../storage-keys/local.js';

export interface LocalRepositoryContext {
  readonly namespace: string;
  readonly scope: string;
  readonly local: LocalBackend;
  readonly logger: Logger | undefined;
}

interface LoadedLocalDocument {
  readonly doc: LoroDoc;
  readonly versionHash: string;
}

export interface ItemSyncAck {
  readonly counter: number;
  readonly itemVersionHash: string;
}

function parseItemSyncAck(bytes: Uint8Array): ItemSyncAck {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    throw new Error(`invalid item sync ack: ${String(error)}`);
  }
  const parsed = itemSyncAckSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error('invalid item sync ack');
  }
  const [counter, itemVersionHash] = parsed.data;
  return { counter, itemVersionHash };
}

/** Namespace 的本地 Head 与同步 Ack 存储边界。 */
export class LocalRepository implements HeadRepository {
  private readonly keys: LocalKeys;

  constructor(private readonly context: LocalRepositoryContext) {
    this.keys = new LocalKeys(context.scope, context.namespace);
  }

  private directoryOf(target: DocTarget): string {
    switch (target.kind) {
      case 'global':
        return this.keys.globalHeads();
      case 'catalog':
        return this.keys.catalogHeads();
      case 'item':
        return this.keys.itemHeads(target.itemId);
    }
  }

  private keyOf(target: DocTarget, versionHash: string): string {
    switch (target.kind) {
      case 'global':
        return this.keys.globalHead(versionHash);
      case 'catalog':
        return this.keys.catalogHead(target.prefix, versionHash);
      case 'item':
        return this.keys.itemHead(target.itemId, versionHash);
    }
  }

  async listHeads(
    target: DocTarget,
    preListed?: readonly HeadCandidate[],
  ): Promise<HeadCandidate[]> {
    if (preListed !== undefined) {
      return [...preListed];
    }
    const directory = this.directoryOf(target);
    const namePrefix = target.kind === 'catalog'
      ? `${target.prefix}-`
      : undefined;
    const candidates: HeadCandidate[] = [];
    for (
      const key of await this.context.local.records.readdir(
        directory,
        namePrefix,
      )
    ) {
      if (!key.startsWith(directory)) {
        continue;
      }
      const name = key.slice(directory.length);
      if (target.kind === 'catalog') {
        const parsed = this.keys.parseCatalogHeadName(name);
        if (parsed !== undefined && parsed.prefix === target.prefix) {
          candidates.push({ key, versionHash: parsed.versionHash });
        }
        continue;
      }
      const versionHash = this.keys.parseHeadName(name);
      if (versionHash !== undefined) {
        candidates.push({ key, versionHash });
      }
    }
    return candidates;
  }

  async listCatalogHeadGroups(): Promise<Map<string, HeadCandidate[]>> {
    const directory = this.keys.catalogHeads();
    const groups = new Map<string, HeadCandidate[]>();
    for (const key of await this.context.local.records.readdir(directory)) {
      if (!key.startsWith(directory)) {
        continue;
      }
      const parsed = this.keys.parseCatalogHeadName(key.slice(directory.length));
      if (parsed === undefined) {
        continue;
      }
      const group = groups.get(parsed.prefix) ?? [];
      group.push({ key, versionHash: parsed.versionHash });
      groups.set(parsed.prefix, group);
    }
    return groups;
  }

  /** 一次列出当前 Namespace 中已在本地物化的合法 Item 目录。 */
  async listItemIds(): Promise<ItemId[]> {
    const directory = this.keys.items();
    const ids: ItemId[] = [];
    for (const key of await this.context.local.records.readdir(directory)) {
      if (!key.startsWith(directory) || !key.endsWith('/')) {
        continue;
      }
      const parsed = itemIdSchema.safeParse(
        key.slice(directory.length, -1),
      );
      if (parsed.success) {
        ids.push(parsed.data);
      }
    }
    return ids;
  }

  async readHead(candidate: HeadCandidate): Promise<Bytes | undefined> {
    const value = await this.context.local.records.get(candidate.key);
    return value === undefined ? undefined : asBytes(value);
  }

  async writeHead(target: DocTarget, head: MergedHead): Promise<void> {
    await this.context.local.records.put(
      this.keyOf(target, head.versionHash),
      head.snapshot,
    );
  }

  async deleteHead(candidate: HeadCandidate): Promise<void> {
    await this.context.local.records.delete(candidate.key);
  }

  async quarantineHead(candidate: HeadCandidate): Promise<void> {
    const records = this.context.local.records;
    const value = await records.get(candidate.key);
    if (value !== undefined) {
      await records.put(`${candidate.key}.corrupt`, value);
    }
    await records.delete(candidate.key);
  }

  async hasLocalMetadataHeads(): Promise<boolean> {
    const { namespace } = this.context;
    const [globalCandidates, catalogGroups] = await Promise.all([
      this.listHeads({ kind: 'global', namespace }),
      this.listCatalogHeadGroups(),
    ]);
    if (
      globalCandidates.length > 0
      && await this.loadLocalDocument(
        globalCandidates,
        { kind: 'global', namespace },
      ) !== undefined
    ) {
      return true;
    }
    for (const [prefix, candidates] of catalogGroups) {
      if (
        await this.loadLocalDocument(
          candidates,
          { kind: 'catalog', namespace, prefix },
        ) !== undefined
      ) {
        return true;
      }
    }
    return false;
  }

  /** 幂等写入一个本地 Head：文件名由版本决定。 */
  private async writeLocalHead(
    target: DocTarget,
    owned: LoroDoc,
  ): Promise<string> {
    const { snapshot, versionEnc } = documentVersion(owned);
    if (isEmptyVersion(versionEnc)) {
      throw new Error('empty document is not supported');
    }
    const versionHash = await versionHashOf(versionEnc);
    const key = this.keyOf(target, versionHash);
    await this.context.local.records.put(key, snapshot);
    return versionHash;
  }

  private async loadLocalDocument(
    candidates: readonly HeadCandidate[],
    target: DocTarget,
  ): Promise<LoadedLocalDocument | undefined> {
    if (candidates.length === 1) {
      return this.loadSingleLocalDocument(candidates[0]!);
    }
    const doc = createEmptyDoc();
    const result = await mergeHeads({
      target,
      doc,
      localRepository: this,
      localCandidates: candidates,
      logger: this.context.logger,
    });
    return result.versionHash === undefined
      ? undefined
      : { doc, versionHash: result.versionHash };
  }

  /** 单 Head 无需先建空文档再导入；直接复用校验 snapshot 时得到的实例。 */
  private async loadSingleLocalDocument(
    candidate: HeadCandidate,
  ): Promise<LoadedLocalDocument | undefined> {
    let snapshot: Bytes | undefined;
    try {
      snapshot = await this.readHead(candidate);
    } catch (error) {
      if (!(error instanceof CorruptHeadError)) {
        throw error;
      }
      await this.quarantineLocalHead(candidate, error.cause ?? error);
      return undefined;
    }
    if (snapshot === undefined) {
      return undefined;
    }

    let doc: LoroDoc;
    try {
      doc = validateSnapshot(snapshot);
    } catch (error) {
      await this.quarantineLocalHead(candidate, error);
      return undefined;
    }
    const versionEnc = encodedVersion(doc);
    const actualVersionHash = await versionHashOf(versionEnc);
    if (actualVersionHash !== candidate.versionHash) {
      await this.quarantineLocalHead(
        candidate,
        new Error(
          `head version hash mismatch: expected ${candidate.versionHash},`
          + ` got ${actualVersionHash}`,
        ),
      );
      return undefined;
    }
    return isEmptyVersion(versionEnc)
      ? undefined
      : { doc, versionHash: actualVersionHash };
  }

  private async quarantineLocalHead(
    candidate: HeadCandidate,
    error: unknown,
  ): Promise<void> {
    await this.quarantineHead(candidate);
    this.context.logger?.warn('unreadable head quarantined', {
      repository: 'local',
      key: candidate.key,
      error,
    });
  }

  async loadLocalGlobal(): Promise<LoroDoc> {
    const { namespace } = this.context;
    const target: DocTarget = { kind: 'global', namespace };
    const candidates = await this.listHeads(target);
    return (await this.loadLocalDocument(candidates, target))?.doc
      ?? createEmptyDoc();
  }

  async loadLocalCatalog(prefix: string): Promise<CatalogDocument> {
    const { namespace } = this.context;
    const target: DocTarget = { kind: 'catalog', namespace, prefix };
    const candidates = await this.listHeads(target);
    return new CatalogDocument(
      (await this.loadLocalDocument(candidates, target))?.doc
        ?? createEmptyDoc(),
    );
  }

  async loadLocalItem(id: string): Promise<LoroDoc | undefined> {
    const { namespace } = this.context;
    const target: DocTarget = { kind: 'item', namespace, itemId: id };
    const candidates = await this.listHeads(target);
    return (await this.loadLocalDocument(candidates, target))?.doc;
  }

  async persistGlobalHead(owned: LoroDoc): Promise<void> {
    await this.writeLocalHead(
      { kind: 'global', namespace: this.context.namespace },
      owned,
    );
  }

  async persistCatalogHead(
    prefix: string,
    owned: LoroDoc,
  ): Promise<string> {
    return this.writeLocalHead(
      { kind: 'catalog', namespace: this.context.namespace, prefix },
      owned,
    );
  }

  async persistItemHead(
    id: string,
    owned: LoroDoc,
  ): Promise<void> {
    await this.writeLocalHead(
      { kind: 'item', namespace: this.context.namespace, itemId: id },
      owned,
    );
  }

  async readItemSyncAck(id: string): Promise<ItemSyncAck | undefined> {
    const value = await this.context.local.records.get(this.keys.ack(id));
    if (value === undefined) {
      return undefined;
    }
    try {
      return parseItemSyncAck(value);
    } catch (error) {
      // Ack 只是可重建的本地完成标记；损坏等同于缺失，不能阻断数据同步。
      this.context.logger?.warn('invalid item sync ack ignored', { id, error });
      return undefined;
    }
  }

  async deleteItemSyncAck(id: string): Promise<void> {
    await this.context.local.records.delete(this.keys.ack(id));
  }

  async persistItemSyncAck(id: string, ack: ItemSyncAck): Promise<void> {
    await this.context.local.records.put(
      this.keys.ack(id),
      utf8(JSON.stringify([ack.counter, ack.itemVersionHash])),
    );
  }

  /**
   * 以本地 Catalog Head 文件名作为调用方缓存失效标记。单一 Head 与 previous
   * 版本完全相同时直接复用该组；其他情况只加载对应 prefix 的 Loro 文档。
   */
  async catalogGroups(
    previous: readonly CatalogGroup[] = [],
  ): Promise<readonly CatalogGroup[]> {
    const previousByPrefix = new Map(
      previous.map((group) => [group.prefix, group] as const),
    );
    const groups = await this.listCatalogHeadGroups();
    const result: CatalogGroup[] = [];
    for (const [prefix, candidates] of [...groups].sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      const cached = previousByPrefix.get(prefix);
      if (
        cached !== undefined
        && candidates.length === 1
        && candidates[0]!.versionHash === cached.version
      ) {
        result.push(cached);
        continue;
      }
      const loaded = await this.loadLocalDocument(candidates, {
        kind: 'catalog',
        namespace: this.context.namespace,
        prefix,
      });
      if (loaded === undefined) {
        continue;
      }
      const records = new CatalogDocument(loaded.doc).entries().sort((a, b) =>
        a.id.localeCompare(b.id)
      );
      const items = records.map((record) => ({
        id: record.id,
        summary: record.summary,
        ...(record.summaryVersion === undefined ? {} : { summaryVersion: record.summaryVersion }),
        ...(record.summarySchemaVersion === undefined
          ? {} : { summarySchemaVersion: record.summarySchemaVersion }),
        counter: record.counter,
      }));
      result.push({ prefix, version: loaded.versionHash, items });
    }
    return result;
  }
}
