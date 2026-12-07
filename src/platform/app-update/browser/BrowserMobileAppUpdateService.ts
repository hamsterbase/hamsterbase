import { Emitter, type Event } from '@hamsterbase/foundation/event';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import type {
  MobileAppUpdateNative,
  MobileAppUpdateService,
  MobileUpdateCheckResult,
  MobileUpdateManifest,
} from '../common/mobileAppUpdateService';

export const AUTOMATIC_UPDATE_STORAGE_KEY = 'hamsterbase.automaticUpdateChecks';
export const IGNORED_UPDATE_VERSION_STORAGE_KEY = 'hamsterbase.ignoredUpdateVersion';

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const manifestSchema = z.object({
  version: z.string().regex(/^\d{4}\.\d{2}\.\d{4}$/),
  url: z.string(),
});

function parseVersionParts(version: string): readonly number[] | undefined {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return undefined;
  return version.split('.').map(Number);
}

export function isNewerMobileVersion(candidate: string, current: string): boolean {
  const left = parseVersionParts(candidate);
  const right = parseVersionParts(current);
  if (!left || !right) return false;
  for (let index = 0; index < 3; index += 1) {
    const diff = left[index]! - right[index]!;
    if (diff !== 0) return diff > 0;
  }
  return false;
}

function parseManifest(raw: unknown): MobileUpdateManifest {
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) throw new Error(localize('updates.invalidManifest'));
  let url: URL;
  try {
    url = new URL(parsed.data.url);
  } catch {
    throw new Error(localize('updates.invalidManifest'));
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith('.apk')
  ) {
    throw new Error(localize('updates.invalidManifest'));
  }
  return { version: parsed.data.version, url: url.href };
}

export class BrowserMobileAppUpdateService implements MobileAppUpdateService {
  declare readonly _serviceBrand: undefined;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  prompt?: MobileUpdateManifest;
  private activeMode?: 'auto' | 'manual';
  private revision = 0;
  private lastCheckedAt = 0;
  private sessionAutomatic?: boolean;
  private sessionIgnoredVersion?: string;

  constructor(private readonly native?: MobileAppUpdateNative) {}

  get supported(): boolean {
    return Boolean(this.native);
  }

  get canCheckUpdates(): boolean {
    return Boolean(this.native?.canCheckUpdates && this.native.currentVersion);
  }

  get currentVersion(): string | undefined {
    return this.native?.currentVersion;
  }

  get checking(): boolean {
    return this.activeMode === 'manual';
  }

  get automatic(): boolean {
    if (!this.canCheckUpdates) return false;
    try {
      return window.localStorage.getItem(AUTOMATIC_UPDATE_STORAGE_KEY) !== 'off';
    } catch {
      return this.sessionAutomatic ?? true;
    }
  }

  start(onActiveChange?: Event<boolean>): void {
    if (!this.canCheckUpdates) return;
    if (this.automatic) void this.check(false);
    onActiveChange?.((active) => {
      if (active && this.automatic && Date.now() - this.lastCheckedAt >= CHECK_INTERVAL_MS) {
        void this.check(false);
      }
    });
  }

  setAutomatic(enabled: boolean): void {
    if (!this.canCheckUpdates || enabled === this.automatic) return;
    if (!enabled && this.activeMode === 'auto') {
      this.revision += 1;
      this.activeMode = undefined;
    }
    try {
      if (enabled) window.localStorage.removeItem(AUTOMATIC_UPDATE_STORAGE_KEY);
      else window.localStorage.setItem(AUTOMATIC_UPDATE_STORAGE_KEY, 'off');
    } catch {
      this.sessionAutomatic = enabled;
    }
    this.changed.fire();
    if (enabled) void this.check(false);
  }

  private readIgnoredVersion(): string | undefined {
    try {
      return window.localStorage.getItem(IGNORED_UPDATE_VERSION_STORAGE_KEY) ?? undefined;
    } catch {
      return this.sessionIgnoredVersion;
    }
  }

  private writeIgnoredVersion(version: string): void {
    try {
      window.localStorage.setItem(IGNORED_UPDATE_VERSION_STORAGE_KEY, version);
    } catch {
      this.sessionIgnoredVersion = version;
    }
  }

  async check(manual = true): Promise<MobileUpdateCheckResult | undefined> {
    if (!this.native) return undefined;
    if (!this.canCheckUpdates || !this.native.currentVersion) {
      return manual ? { status: 'disabled' } : undefined;
    }
    if (!manual && !this.automatic) return undefined;
    if (this.activeMode === 'manual' || (!manual && this.activeMode)) return undefined;

    const currentVersion = this.native.currentVersion;
    const revision = ++this.revision;
    this.activeMode = manual ? 'manual' : 'auto';
    if (manual) this.changed.fire();

    try {
      const manifest = parseManifest(await this.native.fetchManifest());
      if (revision !== this.revision) return undefined;
      this.lastCheckedAt = Date.now();
      if (isNewerMobileVersion(manifest.version, currentVersion)) {
        if (!manual && manifest.version === this.readIgnoredVersion()) {
          return { status: 'not-available' };
        }
        this.prompt = manifest;
        return { status: 'available', version: manifest.version };
      }
      if (this.prompt && !isNewerMobileVersion(this.prompt.version, currentVersion)) {
        this.prompt = undefined;
      }
      return { status: 'not-available' };
    } catch (error) {
      if (revision !== this.revision) return undefined;
      if (!manual) {
        console.warn('自动检查更新失败', error);
        return undefined;
      }
      const message = errorMessage(error).split('\n')[0]!.slice(0, 300);
      return { status: 'error', message };
    } finally {
      if (revision === this.revision) {
        this.activeMode = undefined;
        this.changed.fire();
      }
    }
  }

  async acceptPrompt(): Promise<void> {
    const target = this.prompt;
    if (!target || !this.native) return;
    await this.native.openDownload(target.url);
    if (this.prompt === target) {
      this.prompt = undefined;
      this.changed.fire();
    }
  }

  ignorePrompt(): void {
    const target = this.prompt;
    if (!target) return;
    this.writeIgnoredVersion(target.version);
    this.prompt = undefined;
    this.changed.fire();
  }
}
