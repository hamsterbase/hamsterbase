import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ServiceProvider } from '@/base/react/useService';
import { MobileInitializationApp } from '@/mobile/view/MobileInitializationApp/MobileInitializationApp';

/** 挂载移动端初始化应用。 */
export function mountMobileInitializationApp(
  element: HTMLElement,
  services: IInstantiationService,
): void {
  createRoot(element).render(
    <ServiceProvider instantiationService={services}>
      <BrowserRouter>
        <MobileInitializationApp />
      </BrowserRouter>
    </ServiceProvider>,
  );
}
