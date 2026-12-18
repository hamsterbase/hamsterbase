import { SmartViewMenuContribution } from './contributions/SmartViewMenuContribution';
import type { ContributionRegistry } from '@hamsterbase/workbench';
import { LibraryMenuContribution } from './contributions/LibraryMenuContribution';

export function registerDesktopSidebarContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', LibraryMenuContribution);
  registry.register('blockStartup', SmartViewMenuContribution);
}
