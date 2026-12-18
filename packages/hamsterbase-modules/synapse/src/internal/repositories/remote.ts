import type { AssetChunkRef, AssetMeta, AssetRef, UploadAssetOptions } from '../../assets.js';
import type { ObjectStorage } from '../../providers/object-storage/index.js';
import {
  CorruptAssetChunkError,
  MissingAssetChunkError,
  UnsupportedFormatError,
} from '../../shared.js';

import type { Bytes } from '../bytes.js';
import { asBytes, toHex } from '../bytes.js';
import { chunkRanges } from '../chunking.js';
import { openEnvelope, sealEnvelope, UnknownEnvelopeVersionError } from '../crypto/envelope.js';
import {
  bypassInlineGetOptions,
  readInlineMetadata,
  type InlineBackfillCommit,
} from '../inline-metadata.js';
import { gunzipBytes, gzipBytes } from '../gzip.js';
import type { HeadCandidate, HeadRepository, MergedHead } from './index.js';
import { CorruptHeadError } from './index.js';
import {
  createEmptyDoc,
  encodedVersion,
  validateSnapshot,
  versionHashOf,
  type DocTarget,
} from '../loro-docs.js';
import { contentHash } from '../crypto/hash.js';
import { assetChunkRefSchema, itemIdSchema, parseAssetRef } from '../schemas.js';
import { libraryGenerationKey, RemoteKeys } from '../storage-keys/remote.js';

export async function decodeGeneration(dataKey: CryptoKey, stored: Uint8Array) {
  const value = await openEnvelope(dataKey, asBytes(stored));
  if (value.length !== 16) throw new Error('Invalid remote replica generation');
  return toHex(value);
}

/** 绑定单个 Namespace 的远端 Head 与 Asset 存储边界。 */
export class RemoteRepository implements HeadRepository {
  private readonly keys: RemoteKeys;

  constructor(
    private readonly objects: ObjectStorage,
    private readonly dataKey: CryptoKey,
    scope: string,
    namespace: string,
    private readonly gzipMediaTypes: readonly string[],
    private readonly initializingGenerations = new Map<string, Promise<string>>(),
    private readonly beforeAssetWrite?: () => Promise<void>,
  ) {
    this.keys = new RemoteKeys(scope, namespace);
  }

  private async publish(key: string, payload: Bytes): Promise<void> {
    await this.objects.put(key, await sealEnvelope(this.dataKey, payload));
  }

  /** 库和命名空间的任意一方重建都应使旧进度失效。 */
  async replicaGeneration(create: boolean, backfills?: InlineBackfillCommit[]): Promise<string> {
    const parts = await Promise.all([
      this.readGeneration(libraryGenerationKey(this.keys.scope), create, backfills),
      this.readGeneration(this.keys.replicaGeneration(), create, backfills),
    ]);
    return parts.join('');
  }

  get supportsBatchPrefetch(): boolean {
    return this.objects.prefetchKeys !== undefined;
  }

  /** 只读预取库和命名空间实例标识，缺失时不创建，用于与只读库标记校验并发。 */
  async peekReplicaGeneration(backfills?: InlineBackfillCommit[]): Promise<string | undefined> {
    const [library, namespace] = await Promise.all([
      this.peekGeneration(libraryGenerationKey(this.keys.scope), backfills),
      this.peekGeneration(this.keys.replicaGeneration(), backfills),
    ]);
    return library !== undefined && namespace !== undefined ? library + namespace : undefined;
  }

  private async peekGeneration(
    key: string,
    backfills?: InlineBackfillCommit[],
  ): Promise<string | undefined> {
    const result = await readInlineMetadata(this.objects, key, (bytes) =>
      decodeGeneration(this.dataKey, bytes),
    );
    if (result?.commit) backfills?.push(result.commit);
    return result?.value;
  }

  private readGeneration(
    key: string,
    create: boolean,
    backfills?: InlineBackfillCommit[],
  ): Promise<string> {
    // 同一库的并发首次同步不能各自覆盖库标识。删除前的只读校验必须重新请求。
    if (!create) return this.loadGeneration(key, false);
    const pending = this.initializingGenerations.get(key);
    if (pending) return pending;
    const request = this.loadGeneration(key, true, backfills).finally(() =>
      this.initializingGenerations.delete(key),
    );
    this.initializingGenerations.set(key, request);
    return request;
  }

  private async loadGeneration(
    key: string,
    create: boolean,
    backfills?: InlineBackfillCommit[],
  ): Promise<string> {
    if (create) {
      const current = await this.peekGeneration(key, backfills);
      if (current !== undefined) return current;
      await this.publish(key, crypto.getRandomValues(new Uint8Array(16)));
    }
    // 删除确认和多设备并发初始化后的读回均以实际正文为准。
    const stored = await this.objects.get(key, bypassInlineGetOptions());
    if (!stored) throw new Error('Missing remote replica generation');
    return decodeGeneration(this.dataKey, stored);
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

  private keyOf(target: DocTarget, hash: string, versionHash: string): string {
    switch (target.kind) {
      case 'global':
        return this.keys.globalHead(hash, versionHash);
      case 'catalog':
        return this.keys.catalogHead(target.prefix, hash, versionHash);
      case 'item':
        return this.keys.itemHead(target.itemId, hash, versionHash);
    }
  }

  private parseCandidate(
    target: DocTarget,
    directory: string,
    key: string,
  ): HeadCandidate | undefined {
    if (!key.startsWith(directory)) {
      return undefined;
    }
    const name = key.slice(directory.length);
    if (target.kind === 'catalog') {
      const parsed = this.keys.parseCatalogHeadName(name);
      return parsed === undefined || parsed.prefix !== target.prefix
        ? undefined
        : {
            key,
            versionHash: parsed.versionHash,
          };
    }
    const parsed = this.keys.parseHeadName(name);
    return parsed === undefined
      ? undefined
      : {
          key,
          versionHash: parsed.versionHash,
        };
  }

  private contentHashOf(candidate: HeadCandidate): string {
    const separator = candidate.key.lastIndexOf('/');
    const name = candidate.key.slice(separator + 1);
    const parsed = this.keys.parseHeadName(name) ?? this.keys.parseCatalogHeadName(name);
    if (parsed === undefined || parsed.versionHash !== candidate.versionHash) {
      throw new Error(`invalid remote head candidate: ${candidate.key}`);
    }
    return parsed.hash;
  }

  /** 文件夹由外部同步工具写入时，正文目录可能先于 Catalog 到达。 */
  async listItemDirectories() {
    const root = this.keys.items();
    if (!this.objects.listDirectories) throw new Error('Upload source cannot enumerate items');
    const ids: string[] = [];
    for (const shard of await this.objects.listDirectories(root)) {
      if (!shard.startsWith(root) || !/^[0-9a-f]{2}\/$/.test(shard.slice(root.length))) continue;
      for (const key of await this.objects.listDirectories(shard)) {
        if (!key.startsWith(shard) || !key.endsWith('/')) continue;
        const id = key.slice(shard.length, -1);
        if (itemIdSchema.safeParse(id).success && shard === root + id.slice(0, 2) + '/')
          ids.push(id);
      }
    }
    return ids;
  }

  async listCatalogHeadGroups(): Promise<Map<string, HeadCandidate[]>> {
    const directory = this.keys.catalogHeads();
    const groups = new Map<string, HeadCandidate[]>();
    for (const key of await this.objects.readdir(directory)) {
      if (!key.startsWith(directory)) {
        continue;
      }
      const parsed = this.keys.parseCatalogHeadName(key.slice(directory.length));
      if (parsed === undefined) {
        continue;
      }
      const group = groups.get(parsed.prefix) ?? [];
      group.push({
        key,
        versionHash: parsed.versionHash,
      });
      groups.set(parsed.prefix, group);
    }
    return groups;
  }

  async listHeads(
    target: DocTarget,
    preListed?: readonly HeadCandidate[],
  ): Promise<HeadCandidate[]> {
    if (preListed !== undefined) {
      return [...preListed];
    }
    const directory = this.directoryOf(target);
    const namePrefix = target.kind === 'catalog' ? `${target.prefix}-` : undefined;
    const candidates: HeadCandidate[] = [];
    for (const key of await this.objects.readdir(directory, namePrefix)) {
      const candidate = this.parseCandidate(target, directory, key);
      if (candidate !== undefined) {
        candidates.push(candidate);
      }
    }
    return candidates;
  }

  async matchesSnapshot(candidate: HeadCandidate, snapshot: Bytes): Promise<boolean> {
    return (await contentHash(snapshot)) === this.contentHashOf(candidate);
  }

  async readPublished(target: DocTarget, candidates?: readonly HeadCandidate[]) {
    let document: ReturnType<typeof validateSnapshot> | undefined;
    const listed = await this.listHeads(target, candidates);
    const seen = new Set(listed.map(({ key }) => key));
    for (const candidate of listed) {
      const snapshot = await this.readHead(candidate, true);
      if (snapshot === undefined) {
        for (const next of await this.listHeads(target)) {
          if (seen.has(next.key)) continue;
          seen.add(next.key);
          listed.push(next);
        }
        continue;
      }
      const head = validateSnapshot(snapshot);
      if ((await versionHashOf(encodedVersion(head))) !== candidate.versionHash) {
        throw new Error('Unverified remote head: ' + candidate.key);
      }
      if (document) document.import(snapshot);
      else document = head;
    }
    return document ?? createEmptyDoc();
  }

  async readHead(candidate: HeadCandidate, fresh = false): Promise<Bytes | undefined> {
    // LIST 与 GET 不一致时不能将该版本视作已被合并，否则可能误删仍存在的远端 Head。
    const stored = fresh
      ? await this.objects.get(candidate.key, { fresh: true })
      : ((await this.objects.get(candidate.key)) ??
        (await this.objects.get(candidate.key, { fresh: true })));
    if (stored === undefined) {
      const { key } = candidate;
      const split = key.lastIndexOf('/') + 1;
      const keys = await this.objects.readdir(key.slice(0, split), key.slice(split));
      if (keys.includes(key)) throw new Error(`listed head missing: ${key}`);
      return undefined;
    }
    const snapshot = await openEnvelope(this.dataKey, asBytes(stored));
    if (!(await this.matchesSnapshot(candidate, snapshot))) {
      throw new CorruptHeadError(
        candidate.key,
        new Error(`content hash mismatch for ${candidate.key}`),
      );
    }
    return snapshot;
  }

  async writeHead(target: DocTarget, head: MergedHead): Promise<string> {
    const hash = await contentHash(head.snapshot);
    const key = this.keyOf(target, hash, head.versionHash);
    await this.publish(key, head.snapshot);
    return key;
  }

  async deleteHead(candidate: HeadCandidate): Promise<void> {
    await this.objects.delete(candidate.key);
  }

  async uploadAsset(
    bytes: Uint8Array,
    meta?: AssetMeta,
    options?: UploadAssetOptions,
  ): Promise<AssetRef> {
    const { byteLength } = bytes;
    if (!Number.isSafeInteger(byteLength) || byteLength <= 0) {
      throw new Error(`empty or invalid asset byteLength: ${byteLength}`);
    }
    const encoding: AssetChunkRef['encoding'] =
      meta?.mediaType !== undefined && this.gzipMediaTypes.includes(meta.mediaType)
        ? 'gzip'
        : 'identity';

    const id = await contentHash(bytes);
    const chunks: AssetChunkRef[] = [];
    let completedBytes = 0;
    for (const range of chunkRanges(byteLength)) {
      const plaintext = bytes.slice(range.start, range.end) as Bytes;
      const chunkId = await contentHash(plaintext);
      const chunk = { id: chunkId, byteLength: plaintext.byteLength, encoding };
      await this.ensureChunk(chunk, async () => plaintext, options?.repairCorruptChunks === true);
      chunks.push(chunk);
      completedBytes += plaintext.byteLength;
      options?.onProgress?.({ completedBytes, totalBytes: byteLength });
    }

    return {
      id,
      byteLength,
      ...(meta?.mediaType !== undefined ? { mediaType: meta.mediaType } : {}),
      ...(meta?.fileName !== undefined ? { fileName: meta.fileName } : {}),
      chunks,
    };
  }

  private async decodeChunk(
    chunk: AssetChunkRef,
    envelope: Uint8Array,
    verifyAddress: boolean,
  ): Promise<Bytes> {
    try {
      const payload = await openEnvelope(this.dataKey, asBytes(envelope));
      const plaintext =
        chunk.encoding === 'gzip' ? await gunzipBytes(payload, chunk.byteLength) : payload;
      if (plaintext.byteLength !== chunk.byteLength) throw new Error('chunk length mismatch');
      if (verifyAddress && (await contentHash(plaintext)) !== chunk.id)
        throw new Error('chunk hash mismatch');
      return plaintext;
    } catch (cause) {
      if (cause instanceof UnsupportedFormatError || cause instanceof UnknownEnvelopeVersionError)
        throw cause;
      throw new CorruptAssetChunkError(this.keys.chunk(chunk.id, chunk.encoding), cause);
    }
  }

  async prefetchAssets(inputs: readonly AssetRef[]): Promise<void> {
    if (!this.objects.prefetchKeys || inputs.length === 0) return;
    const keys = new Set<string>();
    for (const input of inputs) {
      const ref = parseAssetRef(input);
      for (const chunk of ref.chunks) {
        keys.add(this.keys.chunk(chunk.id, chunk.encoding));
      }
    }
    if (keys.size === 0) return;
    await this.objects.prefetchKeys([...keys]);
  }

  async readAssetChunk(input: AssetChunkRef, verifyAddress = true): Promise<Bytes> {
    const chunk = assetChunkRefSchema.parse(input);
    const key = this.keys.chunk(chunk.id, chunk.encoding);
    const envelope = await this.objects.get(key);
    if (!envelope) throw new MissingAssetChunkError(key);
    try {
      return await this.decodeChunk(chunk, envelope, verifyAddress);
    } catch (error) {
      // 其他客户端可能已经修复了分块，本端仍持有旧 HTTP 响应或旧 Drive 文件 ID。
      if (!(error instanceof CorruptAssetChunkError)) throw error;
      const fresh = await this.objects.get(key, { fresh: true });
      if (!fresh) throw new MissingAssetChunkError(key);
      return this.decodeChunk(chunk, fresh, verifyAddress);
    }
  }

  async verifyAsset(
    input: AssetRef,
    original?: Uint8Array,
    existingOnly = false,
  ): Promise<boolean> {
    const ref = parseAssetRef(input);
    if (
      original &&
      (original.byteLength !== ref.byteLength || (await contentHash(original)) !== ref.id)
    ) {
      throw new Error('original asset mismatch');
    }
    let written = false;
    let offset = 0;
    for (const chunk of ref.chunks) {
      const start = offset;
      offset += chunk.byteLength;
      try {
        await this.ensureChunk(chunk);
      } catch (error) {
        if (existingOnly && error instanceof MissingAssetChunkError) continue;
        if (
          !original ||
          !(error instanceof MissingAssetChunkError || error instanceof CorruptAssetChunkError)
        ) {
          throw error;
        }
        // 只有调用方提供了匹配的原件且当前块的内容地址也吻合，才可替换已损坏的密文。
        const plaintext = asBytes(original.slice(start, offset));
        if ((await contentHash(plaintext)) !== chunk.id) throw new Error('original chunk mismatch');
        if (!written) await this.beforeAssetWrite?.();
        const key = this.keys.chunk(chunk.id, chunk.encoding);
        await this.publish(key, chunk.encoding === 'gzip' ? await gzipBytes(plaintext) : plaintext);
        written = true;
      }
    }
    return written;
  }

  private async ensureChunk(
    chunk: AssetChunkRef,
    read?: () => Promise<Uint8Array>,
    repair = false,
  ): Promise<void> {
    const key = this.keys.chunk(chunk.id, chunk.encoding);
    const existing = await this.objects.get(key, { fresh: true });
    let corrupt: CorruptAssetChunkError | undefined;
    if (existing !== undefined) {
      try {
        await this.decodeChunk(chunk, existing, true);
        return;
      } catch (error) {
        if (!repair || !(error instanceof CorruptAssetChunkError)) throw error;
        corrupt = error;
      }
    }
    if (!read) throw new MissingAssetChunkError(key);
    const plaintext = asBytes(
      await read().catch((error: unknown) => {
        if (corrupt && error instanceof MissingAssetChunkError) throw corrupt;
        throw error;
      }),
    );
    await this.publish(key, chunk.encoding === 'gzip' ? await gzipBytes(plaintext) : plaintext);
  }

  async copyAsset(
    ref: AssetRef,
    read: (chunk: AssetChunkRef) => Promise<Uint8Array>,
  ): Promise<void> {
    let verified = false;
    for (const chunk of parseAssetRef(ref).chunks) {
      await this.ensureChunk(
        chunk,
        async () => {
          const bytes = await read(chunk);
          if (bytes.byteLength !== chunk.byteLength || (await contentHash(bytes)) !== chunk.id)
            throw new CorruptAssetChunkError(
              this.keys.chunk(chunk.id, chunk.encoding),
              new Error('source chunk mismatch'),
            );
          if (this.beforeAssetWrite && !verified) {
            await this.beforeAssetWrite();
            verified = true;
          }
          return bytes;
        },
        true,
      );
    }
  }

  /** 低层可只做信封认证。公开的 Namespace 还须防止同库等长密文被缓存到错误的内容地址。 */
  async readAsset(ref: AssetRef, verifyAddress = false): Promise<Uint8Array> {
    const parsed = parseAssetRef(ref);
    const result = new Uint8Array(parsed.byteLength);
    let offset = 0;
    for (const chunk of parsed.chunks) {
      const plaintext = await this.readAssetChunk(chunk, verifyAddress);
      result.set(plaintext, offset);
      offset += plaintext.byteLength;
    }
    return result;
  }
}
