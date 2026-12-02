import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { DesktopLayoutContribution } from './DesktopLayoutContribution';

export function registerDesktopLayoutContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', DesktopLayoutContribution);
}
