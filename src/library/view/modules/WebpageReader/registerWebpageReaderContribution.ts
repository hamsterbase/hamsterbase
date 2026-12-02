import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { WebpageReaderViewContribution } from './contributions/WebpageReaderViewContribution';

export function registerWebpageReaderContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', WebpageReaderViewContribution);
}
