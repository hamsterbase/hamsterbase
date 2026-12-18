import type { AccountService } from '@hamsterbase/account';
import { localize } from '@/base/locales/nls';
import type { AnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  type FreeLimitSource,
} from '@/platform/analytics/common/analyticsEvents';
import type { SynapseService } from '@/services/synapse/common/synapseService';

export let FREE_LIBRARY_LIMIT = 200;

export function setFreeLibraryLimit(limit: number) {
  FREE_LIBRARY_LIMIT = limit;
}

export async function ensureLibraryCapacity(
  synapse: SynapseService,
  accounts: AccountService,
  analytics: AnalyticsService,
  action: FreeLimitSource | { restore: 'webpages' | 'ebooks'; id: string },
) {
  if (accounts.account?.allProductsUnlocked) return;
  const session = synapse.getSession();
  if (!session) throw new Error(localize('error.synapseLibraryNotOpen'));
  const [pages, books] = await Promise.all([
    session.webpages.entries(),
    session.ebooks?.entries() ?? [],
  ]);
  const webpages = pages.filter(({ summary }) => summary.isDeleted !== 1);
  const ebooks = books.filter(({ summary }) => summary.isDeleted !== 1);
  const total = webpages.length + ebooks.length;
  if (total < FREE_LIBRARY_LIMIT) return;
  if (typeof action === 'string') {
    analytics.track(ANALYTICS_EVENTS.FREE_LIMIT_REACHED, { source: action });
  } else {
    // 撤销删除沿用批量导入的边界，恰好达到上限时仍允许恢复。
    const active = action.restore === 'webpages' ? webpages : ebooks;
    if (total === FREE_LIBRARY_LIMIT || active.some(({ id }) => id === action.id)) return;
  }
  throw new Error(localize('account.limitReached', { limit: FREE_LIBRARY_LIMIT }));
}
