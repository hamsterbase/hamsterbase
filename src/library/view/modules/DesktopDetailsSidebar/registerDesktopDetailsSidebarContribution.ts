import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { AnnotationCardMenuContribution } from './contributions/AnnotationCardMenuContribution';
import { DetailsViewContribution } from './contributions/DetailsViewContribution';

export function registerDesktopDetailsSidebarContribution(registry: ContributionRegistry): void {
  registry.register('blockStartup', DetailsViewContribution);
  registry.register('blockStartup', AnnotationCardMenuContribution);
}
