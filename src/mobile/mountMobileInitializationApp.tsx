import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { RouterProvider } from 'react-router';
import { renderAppRoot } from '@/base/react/renderAppRoot';
import { ServiceProvider } from '@/base/react/useService';
import { reportFrontendError } from '@/platform/analytics/common/errorReporter';
import { createMobileInitializationRouter } from '@/mobile/view/MobileInitializationApp/createMobileInitializationRouter';

export function mountMobileInitializationApp(
  element: HTMLElement,
  services: IInstantiationService,
): void {
  const router = createMobileInitializationRouter();
  renderAppRoot(
    element,
    <ServiceProvider instantiationService={services}>
      <RouterProvider router={router} useTransitions={false} />
    </ServiceProvider>,
    reportFrontendError,
  );
}
