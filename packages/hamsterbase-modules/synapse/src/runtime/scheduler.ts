import { SummaryError } from '../sync/index.js';
import { CorruptAssetChunkError, MissingAssetChunkError } from '../index.js';
import type { RuntimeSettings } from './config.js';
import { isRetryableSyncError } from './errors.js';

export type Unsubscribe = () => void;

export interface SyncFailure {
  readonly namespace: string;
  readonly target: string;
  readonly error: Error;
}

export interface SyncState {
  readonly status: 'idle' | 'syncing' | 'offline' | 'paused' | 'error';
  /** 简化的活动状态。暂停和离线期间仍能展示上一次传输错误。 */
  readonly activity: 'idle' | 'syncing' | 'error';
  readonly error?: Error;
  /** 运行中与排队的任务数。一轮完整同步只算一个任务。 */
  readonly pending: number;
  /** 文件夹两侧尚未确认一致的条目数，失败和离线期间保留。 */
  readonly remaining: number;
  readonly completed: number;
  /** 本次打开后在文件夹与云端间完成传输的条目次数。 */
  readonly transferred: number;
  readonly failed: number;
  readonly errors: readonly SyncFailure[];
  readonly lastSyncedAt?: number;
  readonly nextRetryAt?: number;
}

export class Events<T> {
  private readonly listeners = new Set<(value: T) => void>();
  subscribe(listener: (value: T) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(value: T) {
    for (const listener of this.listeners) {
      try {
        void Promise.resolve(listener(value)).catch(() => {});
      } catch {
        // 观察者不能中断写入或影响其他订阅者。
      }
    }
  }
  clear() {
    this.listeners.clear();
  }
}

export async function settle(
  tasks: Iterable<Promise<unknown>>,
  failed?: ReadonlySet<string>,
  unavailable: readonly Error[] = [],
) {
  const results = await Promise.allSettled(tasks);
  const errors = results
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason);
  errors.unshift(...unavailable);
  if (failed?.size) errors.unshift(new SummaryError([...failed]));
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, String(errors[0]));
}

/** 单条错误不应阻断同一命名空间的轮询。混有鉴权、网络等错误时仍按重试策略处理。 */
export function onlyItemErrors(error: unknown): boolean {
  if (error instanceof AggregateError)
    return error.errors.length > 0 && error.errors.every(onlyItemErrors);
  return (
    error instanceof SummaryError ||
    error instanceof CorruptAssetChunkError ||
    error instanceof MissingAssetChunkError
  );
}

/** 全量同步把摘要错误排在传输错误前面。修复摘要不能顺带清除传输错误。 */
function afterRepair(error: Error, id: string): Error | undefined {
  const [summary, ...others] = error instanceof AggregateError ? error.errors : [error];
  if (!(summary instanceof SummaryError) || !summary.ids.includes(id)) return error;
  const ids = summary.ids.filter((failed) => failed !== id);
  if (ids.length) others.unshift(new SummaryError(ids, { cause: summary.cause }));
  if (!others.length) return undefined;
  if (others.length === 1 && others[0] instanceof Error) return others[0];
  return new AggregateError(others, String(others[0]));
}

type Work = {
  publication?: boolean;
  namespace: string;
  target: string;
  beforeRun?: () => Promise<void>;
  run: () => Promise<void | 'paused'>;
};

type Job = Work & {
  delayed?: ReturnType<typeof setTimeout>;
  promise: Promise<void>;
  resolve(): void;
  reject(reason: unknown): void;
};

interface Failure extends SyncFailure {
  started: number;
  reported: number;
  work: Work;
  attempt: number;
  failedAt: number;
}

export class Scheduler {
  readonly changes = new Events<SyncState>();
  private readonly queued = new Map<string, Job>();
  private readonly active = new Map<string, Job>();
  private readonly failures = new Map<string, Failure>();
  private readonly successfulScans = new Map<string, number>();
  private readonly remaining = new Map<string, number>();
  private readonly waiters = new Set<(error: Error) => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private nextRetryAt?: number;
  private completed = 0;
  private transferred = 0;
  private lastSyncedAt?: number;
  private sequence = 0;
  private stopped = false;
  private online = true;
  private paused = false;
  private draining = false;

  constructor(
    private policy: RuntimeSettings['sync'],
    private readonly exclusiveScan: boolean,
  ) {}

  configure(policy: RuntimeSettings['sync']) {
    this.policy = policy;
    this.resume();
  }

  private retryAt(failure: Failure) {
    const retry = this.policy.retry;
    if (!retry.enabled || !isRetryableSyncError(failure.error)) return Infinity;
    return (
      failure.failedAt +
      Math.min(retry.maxDelay, retry.initialDelay * retry.backoff ** (failure.attempt - 1))
    );
  }

  get blocked() {
    return this.stopped || this.paused || !this.online;
  }
  get suspended() {
    return this.paused && !this.stopped;
  }
  get canRefreshOffline() {
    return !this.online && !this.paused && !this.stopped;
  }
  get state(): SyncState {
    const errors = Array.from(this.failures.values(), ({ namespace, target, error }) => ({
      namespace,
      target,
      error,
    }));
    const pending = this.queued.size + this.active.size;
    return {
      activity: errors.length ? 'error' : pending && !this.blocked ? 'syncing' : 'idle',
      error: errors[0]?.error,
      status: this.paused
        ? 'paused'
        : !this.online
          ? 'offline'
          : errors.length
            ? 'error'
            : pending
              ? 'syncing'
              : 'idle',
      pending,
      remaining: Array.from(this.remaining.values()).reduce((n, count) => n + count, 0),
      completed: this.completed,
      transferred: this.transferred,
      failed: errors.length,
      errors,
      lastSyncedAt: this.lastSyncedAt,
      nextRetryAt: this.nextRetryAt,
    };
  }

  scanMayWait(namespace: string) {
    return (
      this.active.has(namespace + '/full') ||
      this.active.size + this.queued.size >= this.policy.concurrency ||
      this.writes(namespace).length > 0
    );
  }

  canPoll(namespace: string) {
    const key = namespace + '/full';
    if (this.active.has(key) || this.queued.has(key)) return false;
    const failure = this.failures.get(key);
    return !failure || onlyItemErrors(failure.error);
  }

  transferredItem() {
    this.transferred++;
  }

  setRemaining(namespace: string, count: number) {
    if (this.remaining.get(namespace) === count) return;
    this.remaining.set(namespace, count);
    this.notify();
  }

  private writes(namespace: string) {
    return [...this.active.values(), ...this.queued.values()].filter(
      (job) => job.namespace === namespace && job.target !== 'full',
    );
  }

  /** 手动同步覆盖调用前入队的定向任务，不能用旧扫描确认其结果。 */
  async waitForWrites(namespace: string) {
    const jobs = this.writes(namespace);
    for (const job of jobs) this.delay(job, 0);
    this.drain();
    await this.wait(Promise.allSettled(jobs.map((job) => job.promise)));
    this.assertReady();
  }

  private notify() {
    if (!this.stopped) this.changes.emit(this.state);
  }

  private delay(job: Job, ms: number) {
    clearTimeout(job.delayed);
    job.delayed =
      ms > 0
        ? setTimeout(() => {
            job.delayed = undefined;
            this.drain();
          }, ms)
        : undefined;
  }

  schedule(work: Work, reuseRunning = false, delay = 0): Promise<void> {
    if (this.stopped) return Promise.reject(new Error('Library closed'));
    const key = work.namespace + '/' + work.target;
    const existing = this.queued.get(key) ?? (reuseRunning ? this.active.get(key) : undefined);
    if (existing) {
      if (!work.publication) existing.publication = false;
      if (existing.delayed !== undefined) {
        this.delay(existing, delay);
        this.drain();
      }
      return existing.promise;
    }
    // 出队后同一键最多再排一轮，进行中的请求无法确认稍后保存的版本。
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<void>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    const job = { ...work, promise, resolve, reject };
    this.delay(job, delay);
    this.queued.set(key, job);
    if (this.failures.has(key)) this.armRetry();
    this.notify();
    this.drain();
    return promise;
  }

  /** 只合并自动发布。显式定向请求、失败重试可能还要求读取仅在云端的条目。 */
  combinePublications(namespace: string, full: Promise<void>) {
    for (const [key, job] of this.queued) {
      if (job.namespace !== namespace || job.target === 'full' || !job.publication) continue;
      clearTimeout(job.delayed);
      this.queued.delete(key);
      void full.then(job.resolve, job.reject);
    }
    this.notify();
  }

  private drain() {
    if (this.blocked || this.draining) return;
    this.draining = true;
    queueMicrotask(() => {
      this.draining = false;
      for (const [key, job] of this.queued) {
        if (this.blocked || this.active.size >= this.policy.concurrency) break;
        if (job.delayed !== undefined || this.active.has(key)) continue;
        // Web 的完整扫描和定向发布共用同一个远端目录。排队期间本地编辑仍可继续。
        if (
          this.exclusiveScan &&
          (job.target === 'full'
            ? Array.from(this.active.values()).some((active) => active.namespace === job.namespace)
            : this.active.has(job.namespace + '/full'))
        )
          continue;
        this.queued.delete(key);
        this.active.set(key, job);
        void this.execute(key, job);
      }
    });
  }

  private recordFailure(
    { namespace, target, beforeRun, run }: Work,
    cause: unknown,
    started?: number,
  ) {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    // 较晚启动的全量同步已经确认该副本。旧请求仍向调用者报错，无需恢复失败状态和重试。
    if (
      !this.stopped &&
      (started === undefined || started > (this.successfulScans.get(namespace) ?? 0))
    ) {
      const key = namespace + '/' + target;
      const reported = ++this.sequence;
      this.failures.set(key, {
        namespace,
        target,
        work: { namespace, target, beforeRun, run },
        started: started ?? reported,
        reported,
        error,
        attempt: (this.failures.get(key)?.attempt ?? 0) + 1,
        failedAt: Date.now(),
      });
    }
    return error;
  }

  /** 调度队列外的目录刷新、摘要修复也要报告失败并允许重试。 */
  reportFailure(work: Work, cause: unknown) {
    this.recordFailure(work, cause);
    this.armRetry();
    this.notify();
  }

  private async execute(key: string, job: Job) {
    let started: number | undefined;
    try {
      // 在途的文件夹刷新可能刚登记失败。仅在实际开始新一轮扫描时记录可清除的错误。
      if (job.beforeRun) await job.beforeRun();
      started = ++this.sequence;
      const result = await job.run();
      if (this.stopped) throw new Error('Library closed');
      if (result === 'paused') {
        // 在两个文件之间让出传输名额。恢复后与已有请求共用下一轮，不记成功或失败。
        void this.schedule(job).then(job.resolve, job.reject);
        return;
      }
      // 完整同步只能清除扫描开始前的错误。后到的错误即使文字相同也要保留。
      if (job.target === 'full') {
        this.successfulScans.set(job.namespace, started);
        for (const [id, failure] of this.failures) {
          if (failure.namespace === job.namespace && failure.reported < started)
            this.failures.delete(id);
        }
      } else {
        const own = this.failures.get(key);
        if (own && own.reported < started) this.failures.delete(key);
        // 只修正本次发布开始时已经看到的扫描。期间新启动的扫描可能发现了更新的错误。
        const fullKey = job.namespace + '/full';
        const failure = this.failures.get(fullKey);
        if (failure && failure.started < started) {
          const remaining = afterRepair(failure.error, job.target);
          if (!remaining) this.failures.delete(fullKey);
          else if (remaining !== failure.error)
            this.failures.set(fullKey, { ...failure, error: remaining });
        }
      }
      this.completed++;
      this.lastSyncedAt = Date.now();
      job.resolve();
    } catch (cause) {
      job.reject(this.recordFailure(job, cause, started));
    } finally {
      this.active.delete(key);
      this.armRetry();
      this.notify();
      this.drain();
    }
  }

  private armRetry() {
    clearTimeout(this.timer);
    this.nextRetryAt = undefined;
    if (this.blocked) return;
    for (const [key, failure] of this.failures) {
      if (this.active.has(key) || this.queued.has(key)) continue;
      const at = this.retryAt(failure);
      if (at < (this.nextRetryAt ?? Infinity)) this.nextRetryAt = at;
    }
    if (this.nextRetryAt === undefined) return;
    this.timer = setTimeout(
      () => {
        for (const failure of this.failures.values()) {
          if (this.retryAt(failure) <= Date.now())
            void this.schedule(failure.work, true).catch(() => {});
        }
        this.armRetry();
      },
      Math.max(0, this.nextRetryAt - Date.now()),
    );
  }

  retry() {
    this.assertReady();
    return this.wait(settle(Array.from(this.failures.values(), ({ work }) => this.schedule(work))));
  }

  private interruption() {
    if (this.stopped) return new Error('Library closed');
    if (this.paused) return new Error('Sync paused');
    return new DOMException('Offline', 'NetworkError');
  }

  assertReady() {
    if (this.blocked) throw this.interruption();
  }

  /** 手动请求只等到本次可用期结束，后台发布任务仍留在队列中。 */
  wait<T>(task: Promise<T>): Promise<T> {
    let interrupt!: (error: Error) => void;
    const interrupted = new Promise<never>((_, reject) => {
      interrupt = reject;
      if (this.blocked) reject(this.interruption());
      else this.waiters.add(reject);
    });
    return Promise.race([task, interrupted]).finally(() => this.waiters.delete(interrupt));
  }

  private interruptWaiters() {
    const error = this.interruption();
    for (const interrupt of this.waiters) interrupt(error);
    this.waiters.clear();
  }

  setPaused(paused: boolean) {
    if (paused === this.paused) return;
    this.paused = paused;
    this.resume();
  }

  setOnline(online: boolean) {
    this.online = online;
    this.resume();
  }

  private resume() {
    if (this.blocked) this.interruptWaiters();
    this.armRetry();
    this.notify();
    this.drain();
  }

  async stop() {
    this.stopped = true;
    this.interruptWaiters();
    clearTimeout(this.timer);
    this.changes.clear();
    for (const job of this.queued.values()) {
      clearTimeout(job.delayed);
      job.reject(new Error('Library closed'));
    }
    this.queued.clear();
    await Promise.allSettled(Array.from(this.active.values(), (job) => job.promise));
  }
}
