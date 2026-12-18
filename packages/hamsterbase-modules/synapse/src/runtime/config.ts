import { assertNamespaceName } from '../internal/schemas.js';

export type SyncTrigger = 'foreground' | 'network-online' | 'tab';
export type NetworkType = 'wifi' | 'ethernet' | 'cellular' | 'unknown';
type DownloadMode = 'on-demand' | 'background';

export interface RuntimeSettings {
  readonly sync: {
    readonly concurrency: number;
    readonly interval: number;
    readonly retry: {
      readonly enabled: boolean;
      readonly initialDelay: number;
      readonly maxDelay: number;
      readonly backoff: number;
    };
    readonly triggers: {
      readonly onOpen: boolean;
      readonly onForeground: boolean;
      readonly onReconnect: boolean;
      readonly minInterval: number;
      readonly tabMinInterval: number;
    };
  };
  readonly download: {
    readonly mode: DownloadMode;
    readonly namespaces: Readonly<Record<string, DownloadMode>>;
    readonly concurrency: number;
    readonly wifiOnly: boolean;
  };
  readonly cache: { readonly maxBytes: number };
}

type Patch<T> =
  T extends Readonly<Record<string, DownloadMode>>
    ? T
    : { [K in keyof T]?: T[K] extends object ? Patch<T[K]> : T[K] };
export type RuntimeConfiguration = Patch<RuntimeSettings>;

export function defaults(): RuntimeSettings {
  return {
    sync: {
      concurrency: 6,
      interval: 0,
      retry: { enabled: true, initialDelay: 5000, maxDelay: 60_000, backoff: 2 },
      triggers: {
        onOpen: true,
        onForeground: true,
        onReconnect: true,
        minInterval: 0,
        tabMinInterval: 10_000,
      },
    },
    download: { mode: 'on-demand', namespaces: {}, concurrency: 1, wifiOnly: false },
    cache: { maxBytes: 500 * 1024 ** 2 },
  };
}

export function duration(value: number, field: string) {
  if (!Number.isInteger(value) || value < 0 || value > 2_147_483_647)
    throw new RangeError('Invalid ' + field);
}

export function configureSettings(
  base: RuntimeSettings,
  patch: RuntimeConfiguration,
): RuntimeSettings {
  const retry = Object.freeze({ ...base.sync.retry, ...patch.sync?.retry });
  const triggers = Object.freeze({ ...base.sync.triggers, ...patch.sync?.triggers });
  const sync = Object.freeze({ ...base.sync, ...patch.sync, retry, triggers });
  const namespaces = Object.freeze({ ...base.download.namespaces, ...patch.download?.namespaces });
  for (const name of Object.keys(namespaces)) assertNamespaceName(name);
  const download = Object.freeze({ ...base.download, ...patch.download, namespaces });
  const cache = Object.freeze({ ...base.cache, ...patch.cache });
  for (const count of [sync.concurrency, download.concurrency]) {
    if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Invalid concurrency');
  }
  duration(sync.interval, 'interval');
  duration(triggers.tabMinInterval, 'tab interval');
  duration(triggers.minInterval, 'trigger interval');
  duration(retry.initialDelay, 'retry delay');
  duration(retry.maxDelay, 'maximum retry delay');
  if (
    !retry.initialDelay ||
    retry.maxDelay < retry.initialDelay ||
    !Number.isFinite(retry.backoff) ||
    retry.backoff < 1
  )
    throw new RangeError('Invalid retry settings');
  if (
    ![
      triggers.onOpen,
      triggers.onForeground,
      triggers.onReconnect,
      retry.enabled,
      download.wifiOnly,
    ].every((v) => typeof v === 'boolean')
  )
    throw new TypeError('Invalid switch');
  if (
    ![download.mode, ...Object.values(namespaces)].every(
      (mode) => mode === 'on-demand' || mode === 'background',
    )
  )
    throw new TypeError('Invalid download mode');
  if (cache.maxBytes !== Infinity && (!Number.isSafeInteger(cache.maxBytes) || cache.maxBytes < 0))
    throw new RangeError('Invalid cache size');
  return Object.freeze({ sync, download, cache });
}
