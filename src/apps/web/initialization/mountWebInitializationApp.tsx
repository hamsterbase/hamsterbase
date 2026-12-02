import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ServiceProvider } from '@/base/react/useService';
import type { BrowserLaunchService } from '../services/BrowserLaunchService';
import { registerWebInitializationServices } from './registerWebInitializationServices';
import { InitializationApp } from './view/InitializationApp/InitializationApp';

export function mountWebInitializationApp(element: HTMLElement, host: BrowserLaunchService): void {
  const services = registerWebInitializationServices(host);
  createRoot(element).render(
    <ServiceProvider instantiationService={services}>
      <BrowserRouter>
        <InitializationApp />
      </BrowserRouter>
    </ServiceProvider>,
  );
}
