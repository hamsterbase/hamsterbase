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
import { createLibraryRouter } from './view/LibraryWorkbench/createLibraryRouter';
import type { LibraryWorkbenchProps } from './view/LibraryWorkbench/LibraryWorkbench';
import {
  IMenuService,
  type MenuService,
  ContributionRegistry,
  INavigationService,
} from '@hamsterbase/workbench';
import { registerLibraryContributions } from './registerLibraryContributions';

interface LibraryWorkbenchOptions {
  readonly services: IInstantiationService;
  readonly view: LibraryWorkbenchProps;
  readonly registerMenu?: (menu: MenuService, accessor: ServicesAccessor) => void;
  readonly hostHandlesForeground?: boolean;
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
  registerLibraryContributions(contributions, options.hostHandlesForeground);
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
