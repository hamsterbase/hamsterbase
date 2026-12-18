import type { ContributionRegistry } from '@hamsterbase/workbench';
import { WebpageReaderViewContribution } from './contributions/WebpageReaderViewContribution';

export function registerWebpageReaderContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', WebpageReaderViewContribution);
}
