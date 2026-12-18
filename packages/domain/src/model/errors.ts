import {
  CorruptAssetChunkError,
  MissingAssetChunkError,
  UnsupportedFormatError,
} from '@hamsterbase-modules/synapse';
import {
  isRetryableSyncError,
  isStorageUnavailableError,
  PendingChangesError,
  SummaryError,
  type SyncState,
} from '@hamsterbase-modules/synapse/runtime';
import {
  defaultTranslate,
  type DomainMessageKey,
  type DomainMessageVariables,
  type DomainTranslatePort,
} from '../ports';

export {
  CorruptAssetChunkError,
  MissingAssetChunkError,
  UnsupportedFormatError,
  PendingChangesError,
  SummaryError,
  isRetryableSyncError,
  isStorageUnavailableError,
};

export class DomainError extends Error {
  constructor(
    readonly code: DomainMessageKey,
    readonly variables?: DomainMessageVariables,
    translate: DomainTranslatePort = defaultTranslate,
    options?: ErrorOptions,
  ) {
    super(translate(code, variables), options);
    this.name = 'DomainError';
  }
}

export class WebpageNotDownloadedError extends DomainError {
  constructor(translate: DomainTranslatePort = defaultTranslate, options?: ErrorOptions) {
    super('error.webpageNotDownloaded', undefined, translate, options);
    this.name = 'WebpageNotDownloadedError';
  }
}

export class EbookNotDownloadedError extends DomainError {
  constructor(translate: DomainTranslatePort = defaultTranslate, options?: ErrorOptions) {
    super('ebook.error.notDownloaded', undefined, translate, options);
    this.name = 'EbookNotDownloadedError';
  }
}

export class InvalidSnapshotContentError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'InvalidSnapshotContentError';
  }
}

function syncCauses(value: unknown): unknown[] {
  const seen = new Set<AggregateError>();
  const causes: unknown[] = [];
  function collect(cause: unknown) {
    if (!(cause instanceof AggregateError) || !cause.errors.length) {
      if (!isStorageUnavailableError(cause)) causes.push(cause);
      return;
    }
    if (seen.has(cause)) return;
    seen.add(cause);
    for (const part of cause.errors) collect(part);
  }
  collect(value);
  return causes;
}

function summaryIds(causes: readonly unknown[]): Set<string> {
  return new Set(causes.flatMap((cause) => (cause instanceof SummaryError ? cause.ids : [])));
}

export function failedSummaryIds(value: unknown): string[] {
  return Array.from(summaryIds(syncCauses(value)));
}

/** 跨进程只传受影响的网页 ID。其他命名空间的错误不能阻止网页刷新。 */
export function failedWebpageIds(state: SyncState): string[] {
  return [
    ...new Set(
      state.errors.flatMap(({ namespace, error }) =>
        namespace === 'webpages' ? failedSummaryIds(error) : [],
      ),
    ),
  ];
}

export function toDomainSyncError(
  value: unknown,
  translate: DomainTranslatePort = defaultTranslate,
  onUnexpectedError?: (error: unknown) => void,
): Error {
  if (isStorageUnavailableError(value)) {
    return new DomainError('library.syncError', undefined, translate, { cause: value });
  }
  // 同一批可能同时失败于网络、格式和摘要。优先提示需要升级或用户处理的具体故障。
  const causes = syncCauses(value);
  if (causes.some((cause) => cause instanceof UnsupportedFormatError)) {
    return new DomainError('error.upgradeRequired', undefined, translate, { cause: value });
  }
  const errors = causes.filter((cause) => !(cause instanceof SummaryError));
  if (!errors.length && causes.length) {
    const ids = summaryIds(causes);
    return new DomainError('library.summaryUnavailable', { count: ids.size }, translate, {
      cause: value,
    });
  }
  const cause = errors.length ? errors[0] : value;
  onUnexpectedError?.(cause);
  return cause instanceof Error
    ? cause
    : new DomainError('error.unknown', { reason: String(cause) }, translate);
}
