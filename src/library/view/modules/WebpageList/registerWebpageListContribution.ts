import type { ContributionRegistry } from '@hamsterbase/workbench';
import { WebpageListViewContribution } from '@/library/view/modules/WebpageList/contributions/WebpageListViewContribution';

export function registerWebpageListContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', WebpageListViewContribution);
}
