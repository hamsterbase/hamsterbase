import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { registerLibrarySwitchAction } from './registerLibrarySwitchAction';
import type {
  IInstantiationService,
  ServicesAccessor,
} from '@hamsterbase/foundation/instantiation';
import { renderAppRoot } from '@/base/react/renderAppRoot';
import { ServiceProvider } from '@/base/react/useService';
import { reportFrontendError } from '@/platform/analytics/common/errorReporter';
import { RouterProvider } from 'react-router';
import type { ExternalLibrarySync } from './services/webpage-sync/WebpageSyncTriggersContribution';
import { createLibraryRouter } from './view/LibraryWorkbench/createLibraryRouter';
import type { LibraryWorkbenchProps } from './view/LibraryWorkbench/LibraryWorkbench';
import { IMenuService, type MenuService } from './workbench/actions/menuService';
import { ContributionRegistry } from './workbench/contributions/ContributionRegistry';
import { INavigationService } from './workbench/navigation/navigationService';
import { registerLibraryContributions } from './registerLibraryContributions';

interface LibraryWorkbenchOptions {
  readonly services: IInstantiationService;
  readonly view: LibraryWorkbenchProps;
  readonly registerMenu?: (menu: MenuService, accessor: ServicesAccessor) => void;
  readonly externalSync?: ExternalLibrarySync;
  readonly hashRouter?: boolean;
  readonly registerExtraContributions?: (registry: ContributionRegistry) => void;
}

/** 每次页面加载创建独立容器。App 提供资料库能力，工作台装配公共服务和视图。 */
export async function mountLibraryWorkbench(
  element: HTMLElement,
  options: LibraryWorkbenchOptions,
): Promise<void> {
  const { services } = options;
  const router = createLibraryRouter(options.view, options.hashRouter);
  services.invokeFunction((accessor) => {
    accessor.get(INavigationService).attach(router);
    const menu = accessor.get(IMenuService);
    if (options.registerMenu) options.registerMenu(menu, accessor);
    else {
      const navigation = accessor.get(ILibraryNavigationService);
      registerLibrarySwitchAction(menu, 'library.exit', () => navigation.openPicker());
    }
  });
  const contributions = new ContributionRegistry();
  registerLibraryContributions(contributions, options.externalSync);
  options.registerExtraContributions?.(contributions);
  await contributions.start('blockStartup', services);
  renderAppRoot(
    element,
    <ServiceProvider instantiationService={services}>
      <RouterProvider router={router} />
    </ServiceProvider>,
    reportFrontendError,
  );

  window.requestAnimationFrame(() => {
    void contributions.start('afterRestored', services).then(() => {
      window.setTimeout(() => void contributions.start('eventually', services));
    });
  });
}
