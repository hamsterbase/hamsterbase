import type { ContributionRegistry } from '@hamsterbase/workbench';
import { KeybindingContribution } from './KeybindingContribution';
import { LibrarySessionContribution } from './LibrarySessionContribution';

export function registerStartupContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', KeybindingContribution);
  registry.register('blockStartup', LibrarySessionContribution);
}
