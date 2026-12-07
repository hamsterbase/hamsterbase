import { Emitter } from '@hamsterbase/foundation/event';
import { DisposableStore, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import type { AccountAction, AccountService, CloudAccount } from '../common/accountService';
import { authenticate, endSession, fetchProfile, SessionExpiredError } from './cloudAccountApi';

const storageKey = 'hamsterbase.cloud.account';

interface SavedAccount extends CloudAccount {
  readonly session: string;
}

function readAccount(): SavedAccount | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (typeof value?.session !== 'string' || !value.session || typeof value.account !== 'string')
      return undefined;
    return {
      account: value.account,
      accountId: typeof value.accountId === 'string' ? value.accountId : null,
      session: value.session,
      allProductsUnlocked: value.allProductsUnlocked === true,
    };
  } catch {
    return undefined;
  }
}

export class BrowserAccountService implements AccountService {
  declare readonly _serviceBrand: undefined;
  private saved = readAccount();
  private revision = 0;
  private readonly disposables = new DisposableStore();
  private readonly changed = this.disposables.add(new Emitter<void>());
  readonly onDidChange = this.changed.event;

  constructor(@IAnalyticsService private readonly analytics: AnalyticsService) {
    const synchronize = () => void this.refresh().catch(() => undefined);
    const storageChanged = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null))
        return;
      this.revision++;
      this.saved = readAccount();
      this.changed.fire();
    };
    window.addEventListener('online', synchronize);
    window.addEventListener('storage', storageChanged);
    this.disposables.add(
      toDisposable(() => {
        window.removeEventListener('online', synchronize);
        window.removeEventListener('storage', storageChanged);
      }),
    );
    if (navigator.onLine) synchronize();
  }

  get account(): CloudAccount | undefined {
    return this.saved;
  }

  async authenticate(action: AccountAction, email: string, password: string): Promise<void> {
    const revision = ++this.revision;
    const account = email.trim();
    const token = await authenticate(action, account, password);
    if (revision !== this.revision) return;
    // 先保存已签发的会话，获取资料时断网也可在下次启动或手动刷新时继续。
    this.save({
      account,
      session: token.session,
      accountId: token.accountId ?? null,
      allProductsUnlocked: false,
    });
    try {
      await this.refresh();
    } finally {
      this.analytics.track(ANALYTICS_EVENTS.ACCOUNT_AUTH_SUCCESS, {
        action,
        unlocked: this.saved?.allProductsUnlocked === true,
      });
    }
  }

  async refresh(): Promise<void> {
    if (!this.saved) return;
    const { session } = this.saved;
    const revision = ++this.revision;
    try {
      const profile = await fetchProfile(session);
      if (revision === this.revision && this.saved?.session === session)
        this.save({ ...profile, session });
    } catch (error) {
      if (this.saved?.session !== session) return;
      if (error instanceof SessionExpiredError) this.save(undefined);
      else if (revision !== this.revision) return;
      throw error;
    }
  }

  async logout(): Promise<void> {
    const session = this.saved?.session;
    this.revision++;
    this.save(undefined);
    // 主动退出在本机立即生效，断网时同样可以切换账户。
    if (session) await endSession(session).catch(() => undefined);
  }

  private save(account: SavedAccount | undefined) {
    if (account) localStorage.setItem(storageKey, JSON.stringify(account));
    else localStorage.removeItem(storageKey);
    this.saved = account;
    this.changed.fire();
  }

  dispose(): void {
    this.revision++;
    this.saved = undefined;
    this.disposables.dispose();
  }
}
