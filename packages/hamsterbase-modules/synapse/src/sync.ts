export type FullSyncPhase =
  | 'catalog-pull'
  | 'item-scan'
  | 'item-sync'
  | 'catalog-push'
  | 'global'
  | 'complete';

export interface SyncProgressCounter {
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
}

export interface FullSyncScanProgress extends SyncProgressCounter {
  readonly selected: number;
}

export interface FullSyncProgress {
  readonly phase: FullSyncPhase;
  readonly scan: FullSyncScanProgress;
  readonly items: SyncProgressCounter;
  readonly catalogs: SyncProgressCounter;
  readonly global: SyncProgressCounter;
}
