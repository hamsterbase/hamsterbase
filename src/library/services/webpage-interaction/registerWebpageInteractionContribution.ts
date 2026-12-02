import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { WebpageInteractionContribution } from './WebpageInteractionContribution';

export function registerWebpageInteractionContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', WebpageInteractionContribution);
}
