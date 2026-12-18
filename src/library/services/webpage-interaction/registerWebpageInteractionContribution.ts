import type { ContributionRegistry } from '@hamsterbase/workbench';
import { WebpageInteractionContribution } from './WebpageInteractionContribution';

export function registerWebpageInteractionContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', WebpageInteractionContribution);
}
