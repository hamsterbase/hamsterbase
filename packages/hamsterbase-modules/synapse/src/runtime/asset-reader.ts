import pMap from 'p-map';
import {
  MissingAssetChunkError,
  type AssetChunkRef,
  type AssetRef,
  type Namespace,
} from '../index.js';
import { parseAssetRef } from '../internal/schemas.js';
import { share } from './operations.js';

interface Part {
  bytes: Uint8Array;
  restored: boolean;
}

/** 并发读取共享同一分块的恢复过程。完整附件读完后再通知索引，避免索引到半个文件。 */
export class AssetReader {
  private readonly chunks = new Map<string, Promise<Part>>();

  constructor(
    private readonly local: Namespace,
    private readonly restore?: (ref: AssetRef) => Promise<void>,
  ) {}

  private load(chunk: AssetChunkRef) {
    const key = [chunk.id, chunk.encoding, chunk.byteLength].join('/');
    return share(this.chunks, key, async () => {
      try {
        return { bytes: await this.local.readAssetChunk(chunk), restored: false };
      } catch (error) {
        if (!(error instanceof MissingAssetChunkError) || !this.restore) throw error;
        await this.restore({ id: chunk.id, byteLength: chunk.byteLength, chunks: [chunk] });
        return { bytes: await this.local.readAssetChunk(chunk), restored: true };
      }
    });
  }

  async chunk(chunk: AssetChunkRef): Promise<Part> {
    const { bytes, restored } = await this.load(chunk);
    return { bytes: bytes.slice(), restored };
  }

  async read(ref: AssetRef, concurrency: number): Promise<Part> {
    const asset = parseAssetRef(ref);
    if (asset.chunks.length === 1) return this.chunk(asset.chunks[0]!);
    const bytes = new Uint8Array(asset.byteLength);
    let restored = false;
    let offset = 0;
    const parts = asset.chunks.map((chunk) => {
      const start = offset;
      offset += chunk.byteLength;
      return { chunk, start };
    });
    await pMap(
      parts,
      async ({ chunk, start }) => {
        const part = await this.load(chunk);
        bytes.set(part.bytes, start);
        restored ||= part.restored;
      },
      { concurrency },
    );
    return { bytes, restored };
  }
}
