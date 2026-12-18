import type { ContributionRegistry } from '@hamsterbase/workbench';
import { DesktopLayoutContribution } from './DesktopLayoutContribution';

export function registerDesktopLayoutContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', DesktopLayoutContribution);
}
