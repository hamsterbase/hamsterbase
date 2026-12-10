import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { ServiceProvider } from '@/base/react/useService';
import { createMobileInitializationRouter } from '@/mobile/view/MobileInitializationApp/createMobileInitializationRouter';

export function mountMobileInitializationApp(
  element: HTMLElement,
  services: IInstantiationService,
): void {
  const router = createMobileInitializationRouter();
  createRoot(element).render(
    <ServiceProvider instantiationService={services}>
      <RouterProvider router={router} useTransitions={false} />
    </ServiceProvider>,
  );
}
