import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router';
import { ServiceProvider } from '@/base/react/useService';
import type { BrowserLaunchService } from '../services/BrowserLaunchService';
import { registerWebInitializationServices } from './registerWebInitializationServices';
import { InitializationApp } from './view/InitializationApp/InitializationApp';

export function mountWebInitializationApp(
  element: HTMLElement,
  host: BrowserLaunchService,
  hashRouter = false,
): void {
  const services = registerWebInitializationServices(host);
  const Router = hashRouter ? HashRouter : BrowserRouter;
  createRoot(element).render(
    <ServiceProvider instantiationService={services}>
      <Router>
        <InitializationApp />
      </Router>
    </ServiceProvider>,
  );
}
