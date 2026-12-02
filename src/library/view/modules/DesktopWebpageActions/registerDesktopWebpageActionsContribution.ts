import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { WebpageMenuContribution } from './contributions/WebpageMenuContribution';
export function registerDesktopWebpageActionsContribution(registry: ContributionRegistry) {
  registry.register('blockStartup', WebpageMenuContribution);
}
