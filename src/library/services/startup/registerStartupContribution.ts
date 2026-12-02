import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { KeybindingContribution } from './KeybindingContribution';
import { LibrarySessionContribution } from './LibrarySessionContribution';

export function registerStartupContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', KeybindingContribution);
  registry.register('blockStartup', LibrarySessionContribution);
}
