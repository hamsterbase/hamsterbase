export interface RemoteHeadName {
  readonly hash: string;
  readonly versionHash: string;
}

export interface CatalogRemoteHeadName extends RemoteHeadName {
  readonly prefix: string;
}

function headName(contentHash: string, versionHash: string): string {
  return `${contentHash}-${versionHash}.loro.enc`;
}

export function libraryGenerationKey(scope: string): string {
  return `${scope}/library-generation.enc`;
}

export class RemoteKeys {
  private readonly root: string;

  constructor(
    readonly scope: string,
    namespace: string,
  ) {
    this.root = `${scope}/${namespace}`;
  }

  replicaGeneration(): string {
    return `${this.root}/replica-generation.enc`;
  }

  globalHeads(): string {
    return `${this.root}/global/heads/`;
  }

  globalHead(contentHash: string, versionHash: string): string {
    return `${this.globalHeads()}${headName(contentHash, versionHash)}`;
  }

  catalogHeads(): string {
    return `${this.root}/catalog/heads_2d_hex/`;
  }

  catalogHead(prefix: string, contentHash: string, versionHash: string): string {
    return `${this.catalogHeads()}${prefix}-${headName(contentHash, versionHash)}`;
  }

  items(): string {
    return `${this.root}/items/`;
  }

  itemHeads(itemId: string): string {
    const shard = itemId.slice(0, 2);
    return `${this.items()}${shard}/${itemId}/heads/`;
  }

  itemHead(itemId: string, contentHash: string, versionHash: string): string {
    return `${this.itemHeads(itemId)}${headName(contentHash, versionHash)}`;
  }

  chunk(chunkId: string, encoding: 'identity' | 'gzip'): string {
    const shard = chunkId.slice(0, 2);
    const extension = encoding === 'gzip' ? '.gz.enc' : '.enc';
    return `${this.root}/assets/${shard}/${chunkId}${extension}`;
  }

  parseHeadName(name: string): RemoteHeadName | undefined {
    const match = /^([0-9a-f]{64})-([0-9a-f]{64})\.loro\.enc$/.exec(name);
    return match === null ? undefined : { hash: match[1]!, versionHash: match[2]! };
  }

  parseCatalogHeadName(name: string): CatalogRemoteHeadName | undefined {
    const match = /^([0-9a-f]{2})-([0-9a-f]{64})-([0-9a-f]{64})\.loro\.enc$/.exec(name);
    return match === null
      ? undefined
      : {
          prefix: match[1]!,
          hash: match[2]!,
          versionHash: match[3]!,
        };
  }
}
