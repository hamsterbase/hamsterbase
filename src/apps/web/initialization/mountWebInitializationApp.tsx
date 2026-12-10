import { BrowserRouter, HashRouter } from 'react-router';
import { renderAppRoot } from '@/base/react/renderAppRoot';
import { ServiceProvider } from '@/base/react/useService';
import { reportFrontendError } from '@/platform/analytics/common/errorReporter';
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
  renderAppRoot(
    element,
    <ServiceProvider instantiationService={services}>
      <Router>
        <InitializationApp />
      </Router>
    </ServiceProvider>,
    reportFrontendError,
  );
}
