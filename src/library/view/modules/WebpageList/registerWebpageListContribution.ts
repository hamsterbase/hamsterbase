import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { WebpageListViewContribution } from '@/library/view/modules/WebpageList/contributions/WebpageListViewContribution';

export function registerWebpageListContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', WebpageListViewContribution);
}
