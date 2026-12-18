import pMap from 'p-map';

import type { Logger } from '../shared.js';
import type { FullSyncPhase, FullSyncProgress, SyncProgressCounter } from '../sync.js';

/** 日志只观察结果。调用方即使提供异步方法，也不能阻塞或中断同步。 */
export function wrapLogger(logger: Logger | undefined): Logger | undefined {
  if (!logger) return undefined;
  const wrap =
    (level: keyof Logger): Logger[typeof level] =>
    (...args) => {
      try {
        const result = logger[level](...args) as unknown;
        if (result !== undefined) {
          void Promise.resolve(result).catch(() => {});
        }
      } catch {
        // 同步抛错的日志实现同样与业务隔离。
      }
    };
  return {
    debug: wrap('debug'),
    info: wrap('info'),
    warn: wrap('warn'),
    error: wrap('error'),
  };
}

export interface MutableCounter {
  total: number;
  succeeded: number;
  failed: number;
}

export interface MutableProgress {
  phase: FullSyncPhase;
  scan: MutableCounter & { selected: number };
  items: MutableCounter;
  catalogs: MutableCounter;
  global: MutableCounter;
}

function counter(): MutableCounter {
  return { total: 0, succeeded: 0, failed: 0 };
}

function copyCounter(value: MutableCounter): SyncProgressCounter {
  return { ...value };
}

/** 隔离可变进度状态，每次只向观察者发送不可变快照。 */
export class FullSyncProgressReporter {
  readonly progress: MutableProgress = {
    phase: 'catalog-pull',
    scan: { ...counter(), selected: 0 },
    items: counter(),
    catalogs: counter(),
    global: counter(),
  };

  constructor(
    private readonly callback: ((progress: FullSyncProgress) => unknown) | undefined,
    private readonly logger: Logger | undefined,
    private readonly namespace: string,
  ) {}

  private logCallbackError(error: unknown): void {
    this.logger?.warn('full sync progress callback failed', {
      namespace: this.namespace,
      error,
    });
  }

  emit(): void {
    const callback = this.callback;
    if (callback === undefined) {
      return;
    }
    const value = this.progress;
    try {
      const result = callback({
        phase: value.phase,
        scan: { ...value.scan },
        items: copyCounter(value.items),
        catalogs: copyCounter(value.catalogs),
        global: copyCounter(value.global),
      });
      if (result !== undefined) {
        void Promise.resolve(result).catch((error: unknown) => {
          this.logCallbackError(error);
        });
      }
    } catch (error) {
      // 进度观察者不得改变同步结果。
      this.logCallbackError(error);
    }
  }

  setPhase(phase: FullSyncPhase): void {
    if (this.progress.phase === phase) {
      return;
    }
    this.progress.phase = phase;
    this.emit();
  }
}

/** 使用 p-map 有界并发；首错立即 reject，已经启动的任务继续收尾。 */
export function mapConcurrent<T, R>(
  values: readonly T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<R[]> {
  return pMap(values, operation, { concurrency });
}

/** 同一 Catalog prefix 的 Item 保持输入顺序，供组内串行执行。 */
export function groupByItemPrefix<T extends { readonly id: string }>(values: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const prefix = value.id.slice(0, 2);
    const group = groups.get(prefix);
    if (group === undefined) {
      groups.set(prefix, [value]);
    } else {
      group.push(value);
    }
  }
  return [...groups.values()];
}
