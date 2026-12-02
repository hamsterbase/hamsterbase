import type {
  AssetChunkRef,
  AssetMeta,
  AssetProgress,
  AssetRef,
} from '../../assets.js';
import type { ObjectStorage } from '../../providers/object-storage/index.js';
import { MissingAssetChunkError } from '../../shared.js';

import type { Bytes } from '../bytes.js';
import { asBytes } from '../bytes.js';
import { chunkRanges } from '../chunking.js';
import { openEnvelope, sealEnvelope } from '../crypto/envelope.js';
import { gunzipBytes, gzipBytes } from '../gzip.js';
import type {
  HeadCandidate,
  HeadRepository,
  MergedHead,
} from './index.js';
import { CorruptHeadError } from './index.js';
import type { DocTarget } from '../loro-docs.js';
import { contentHash } from '../crypto/hash.js';
import { assetChunkRefSchema, parseAssetRef } from '../schemas.js';
import { RemoteKeys } from '../storage-keys/remote.js';

export interface UploadAssetOptions {
  readonly onProgress?: (progress: AssetProgress) => void;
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
  ) {
    this.keys = new RemoteKeys(scope, namespace);
  }

  private async fetch(key: string): Promise<Bytes | undefined> {
    const stored = await this.objects.get(key);
    if (stored === undefined) {
      return undefined;
    }
    return openEnvelope(this.dataKey, asBytes(stored));
  }

  private async publish(key: string, payload: Bytes): Promise<void> {
    await this.objects.put(
      key,
      await sealEnvelope(this.dataKey, payload),
    );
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

  private keyOf(
    target: DocTarget,
    hash: string,
    versionHash: string,
  ): string {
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
    const parsed = this.keys.parseHeadName(name)
      ?? this.keys.parseCatalogHeadName(name);
    if (
      parsed === undefined
      || parsed.versionHash !== candidate.versionHash
    ) {
      throw new Error(`invalid remote head candidate: ${candidate.key}`);
    }
    return parsed.hash;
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
    const namePrefix = target.kind === 'catalog'
      ? `${target.prefix}-`
      : undefined;
    const candidates: HeadCandidate[] = [];
    for (const key of await this.objects.readdir(directory, namePrefix)) {
      const candidate = this.parseCandidate(target, directory, key);
      if (candidate !== undefined) {
        candidates.push(candidate);
      }
    }
    return candidates;
  }

  async readHead(candidate: HeadCandidate): Promise<Bytes | undefined> {
    const snapshot = await this.fetch(candidate.key);
    if (snapshot === undefined) {
      return undefined;
    }
    if (await contentHash(snapshot) !== this.contentHashOf(candidate)) {
      throw new CorruptHeadError(
        candidate.key,
        new Error(`content hash mismatch for ${candidate.key}`),
      );
    }
    return snapshot;
  }

  async writeHead(target: DocTarget, head: MergedHead): Promise<void> {
    const hash = await contentHash(head.snapshot);
    await this.publish(
      this.keyOf(target, hash, head.versionHash),
      head.snapshot,
    );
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
      meta?.mediaType !== undefined
      && this.gzipMediaTypes.includes(meta.mediaType)
        ? 'gzip'
        : 'identity';

    const id = await contentHash(bytes);
    const chunks: AssetChunkRef[] = [];
    let completedBytes = 0;
    for (const range of chunkRanges(byteLength)) {
      const plaintext = bytes.slice(range.start, range.end) as Bytes;
      const chunkId = await contentHash(plaintext);
      const chunk = { id: chunkId, byteLength: plaintext.byteLength, encoding };
      await this.ensureChunk(chunk, async () => plaintext);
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

  private async decodeChunk(chunk: AssetChunkRef, envelope: Uint8Array): Promise<Bytes> {
    const payload = await openEnvelope(this.dataKey, asBytes(envelope));
    const plaintext = chunk.encoding === 'gzip' ? await gunzipBytes(payload, chunk.byteLength) : payload;
    if (plaintext.byteLength !== chunk.byteLength) throw new Error(`chunk length mismatch: ${chunk.id}`);
    return plaintext;
  }

  async readAssetChunk(input: AssetChunkRef): Promise<Bytes> {
    const chunk = assetChunkRefSchema.parse(input);
    const key = this.keys.chunk(chunk.id, chunk.encoding);
    const envelope = await this.objects.get(key);
    if (!envelope) throw new MissingAssetChunkError(key);
    return this.decodeChunk(chunk, envelope);
  }

  private async ensureChunk(chunk: AssetChunkRef, read: () => Promise<Uint8Array>): Promise<void> {
    const key = this.keys.chunk(chunk.id, chunk.encoding);
    const existing = await this.objects.get(key, { fresh: true });
    if (existing !== undefined) {
      const plaintext = await this.decodeChunk(chunk, existing);
      if (await contentHash(plaintext) !== chunk.id) throw new Error(`chunk hash mismatch: ${key}`);
      return;
    }
    const plaintext = asBytes(await read());
    await this.publish(key, chunk.encoding === 'gzip' ? await gzipBytes(plaintext) : plaintext);
  }

  async copyAsset(ref: AssetRef, read: (chunk: AssetChunkRef) => Promise<Uint8Array>): Promise<void> {
    for (const chunk of parseAssetRef(ref).chunks) {
      await this.ensureChunk(chunk, async () => {
        const bytes = await read(chunk);
        if (bytes.byteLength !== chunk.byteLength || await contentHash(bytes) !== chunk.id)
          throw new Error(`source chunk mismatch: ${chunk.id}`);
        return bytes;
      });
    }
  }

  async readAsset(ref: AssetRef): Promise<Uint8Array> {
    const parsed = parseAssetRef(ref);
    const result = new Uint8Array(parsed.byteLength);
    let offset = 0;
    for (const chunk of parsed.chunks) {
      const plaintext = await this.readAssetChunk(chunk);
      result.set(plaintext, offset);
      offset += plaintext.byteLength;
    }
    return result;
  }
}
