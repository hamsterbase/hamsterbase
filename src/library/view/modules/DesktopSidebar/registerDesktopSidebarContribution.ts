import { SmartViewMenuContribution } from './contributions/SmartViewMenuContribution';
import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { LibraryMenuContribution } from './contributions/LibraryMenuContribution';

export function registerDesktopSidebarContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', LibraryMenuContribution);
  registry.register('blockStartup', SmartViewMenuContribution);
}
