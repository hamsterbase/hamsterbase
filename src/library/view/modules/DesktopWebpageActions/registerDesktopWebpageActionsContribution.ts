import type { ContributionRegistry } from '@hamsterbase/workbench';
import { WebpageMenuContribution } from './contributions/WebpageMenuContribution';
export function registerDesktopWebpageActionsContribution(registry: ContributionRegistry) {
  registry.register('blockStartup', WebpageMenuContribution);
}
