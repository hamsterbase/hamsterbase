import type { CatalogEntry } from '@/core/documentModels';
import { SMART_VIEW_SCHEMA_VERSION, type SmartView } from '@/core/smartViewModels';
import { normalizeWebpageSort, sortCatalogEntries } from '@/core/webpageSort';
import { compileWebpageRule } from './compileWebpageRule';
import { renderRuleError } from './ruleTokens';
import { webpageRuleItem } from './webpageRules';

export type ViewStatus = 'ok' | 'empty-rule' | 'invalid-rule' | 'unsupported-version' | 'not-found';
export interface ViewMatches {
  status: ViewStatus;
  items: readonly CatalogEntry[];
  ruleError?: string;
  /** 时间规则下次刷新匹配的时间戳。 */
  refreshAt?: number;
}
export function evaluateSmartView(
  view: Pick<SmartView, 'schemaVersion' | 'rule' | 'sortBy' | 'sortOrder'>,
  items: readonly CatalogEntry[],
  now = Date.now(),
): ViewMatches {
  if (view.schemaVersion > SMART_VIEW_SCHEMA_VERSION)
    return { status: 'unsupported-version', items: [] };
  const compiled = compileWebpageRule(view.rule, now);
  if (!compiled.success)
    return {
      status: compiled.error.code === 'EMPTY_EXPRESSION' ? 'empty-rule' : 'invalid-rule',
      ruleError: renderRuleError(view.rule, compiled.error),
      items: [],
    };
  let refreshAt: number | undefined;
  if (items.length > 0) {
    if (compiled.clockConstant === 'NOW') refreshAt = now - (now % 1000) + 1000;
    if (compiled.clockConstant === 'TODAY') refreshAt = new Date(now).setHours(24, 0, 0, 0);
  }
  const matched = items.filter((entry) => compiled.fn(webpageRuleItem(entry)));
  const sorted =
    view.sortBy !== undefined || view.sortOrder !== undefined
      ? sortCatalogEntries(
          matched,
          normalizeWebpageSort({ field: view.sortBy, direction: view.sortOrder }),
        )
      : matched;
  return {
    status: 'ok',
    items: sorted,
    refreshAt,
  };
}
