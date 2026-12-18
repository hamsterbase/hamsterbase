export interface CatalogLocalHeadName {
  readonly prefix: string;
  readonly versionHash: string;
}

export class LocalKeys {
  private readonly root: string;

  constructor(scope: string, namespace: string) {
    this.root = `${scope}/${namespace}`;
  }

  replicaGeneration(): string {
    return `${this.root}/replica-generation`;
  }

  globalHeads(): string {
    return `${this.root}/global/heads/`;
  }

  globalHead(versionHash: string): string {
    return `${this.globalHeads()}${versionHash}.loro`;
  }

  catalogHeads(): string {
    return `${this.root}/catalog/heads_2d_hex/`;
  }

  catalogHead(prefix: string, versionHash: string): string {
    return `${this.catalogHeads()}${prefix}-${versionHash}.loro`;
  }

  items(): string {
    return `${this.root}/items/`;
  }

  itemHeads(itemId: string): string {
    return `${this.items()}${itemId}/heads/`;
  }

  itemHead(itemId: string, versionHash: string): string {
    return `${this.itemHeads(itemId)}${versionHash}.loro`;
  }

  pendingNotification(itemId: string, versionHash: string): string {
    return `${this.itemHeads(itemId)}${versionHash}.pending`;
  }

  ack(itemId: string): string {
    return `${this.items()}${itemId}/sync-ack`;
  }

  parseHeadName(name: string): string | undefined {
    return /^([0-9a-f]{64})\.loro$/.exec(name)?.[1];
  }

  parsePendingNotification(name: string): string | undefined {
    return /^([0-9a-f]{64})\.pending$/.exec(name)?.[1];
  }

  parseCatalogHeadName(name: string): CatalogLocalHeadName | undefined {
    const match = /^([0-9a-f]{2})-([0-9a-f]{64})\.loro$/.exec(name);
    return match === null ? undefined : { prefix: match[1]!, versionHash: match[2]! };
  }
}
