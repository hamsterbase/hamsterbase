import {
  WebpageSyncTriggersContribution,
  type ExternalLibrarySync,
} from './services/webpage-sync/WebpageSyncTriggersContribution';
import { registerDesktopConfirmDialogContribution } from '@/library/view/overlays/DesktopConfirmDialog/registerDesktopConfirmDialogContribution';
import { registerDesktopWebpageActionsContribution } from '@/library/view/modules/DesktopWebpageActions/registerDesktopWebpageActionsContribution';
import { registerDesktopSmartViewDialogContribution } from '@/library/view/overlays/DesktopSmartViewDialog/registerDesktopSmartViewDialogContribution';
import type { ContributionRegistry } from '@/library/workbench/contributions/ContributionRegistry';
import { registerDesktopLayoutContribution } from '@/library/services/desktop-layout/registerDesktopLayoutContribution';
import { registerStartupContribution } from '@/library/services/startup/registerStartupContribution';
import { registerWebpageInteractionContribution } from '@/library/services/webpage-interaction/registerWebpageInteractionContribution';
import { registerReaderModeContribution } from '@/library/services/webpage-interaction/registerReaderModeContribution';
import { registerWebpageListNavigationContribution } from '@/library/services/webpage-list/registerWebpageListNavigationContribution';
import { registerDesktopDetailsSidebarContribution } from '@/library/view/modules/DesktopDetailsSidebar/registerDesktopDetailsSidebarContribution';
import { registerDesktopSidebarContribution } from '@/library/view/modules/DesktopSidebar/registerDesktopSidebarContribution';
import { registerWebpageListContribution } from '@/library/view/modules/WebpageList/registerWebpageListContribution';
import { registerWebpageReaderContribution } from '@/library/view/modules/WebpageReader/registerWebpageReaderContribution';
import { registerDesktopToastContribution } from '@/library/view/overlays/DesktopToast/registerDesktopToastContribution';
import { registerDesktopSearchDialogContribution } from '@/library/view/overlays/DesktopSearchDialog/registerDesktopSearchDialogContribution';

/** 本应用全部 contribution 的清单；顺序即同一阶段内的执行顺序。 */
export function registerLibraryContributions(
  registry: ContributionRegistry,
  externalSync?: ExternalLibrarySync,
): void {
  registerStartupContribution(registry);
  registerDesktopLayoutContribution(registry);
  registerWebpageReaderContribution(registry);
  registerWebpageListContribution(registry);
  registerDesktopDetailsSidebarContribution(registry);
  registerDesktopSidebarContribution(registry);
  registerWebpageInteractionContribution(registry);
  registerDesktopWebpageActionsContribution(registry);
  registerWebpageListNavigationContribution();
  registerReaderModeContribution();
  registerDesktopToastContribution();
  registerDesktopConfirmDialogContribution();
  registerDesktopSmartViewDialogContribution();
  registerDesktopSearchDialogContribution();
  registry.registerFactory('afterRestored', (services) =>
    services.createInstance(WebpageSyncTriggersContribution, externalSync),
  );
}
