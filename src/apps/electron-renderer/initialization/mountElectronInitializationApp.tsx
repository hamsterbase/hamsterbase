import { ToastStore } from '@hamsterbase-modules/ui';
import { renderAppRoot } from '@/base/react/renderAppRoot';
import { ServiceProvider } from '@/base/react/useService';
import { reportFrontendError } from '@/platform/analytics/common/errorReporter';
import type { FolderWindowTarget } from '@hamsterbase/library';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { ElectronLibraryWindowService } from '../services/window/ElectronLibraryWindowService';
import { registerElectronInitializationServices } from './registerElectronInitializationServices';
import { FolderInitializationApp } from './view/FolderInitializationApp/FolderInitializationApp';

export async function mountElectronInitializationApp(
  element: HTMLElement,
  bridge: ElectronBridge,
  windows: ElectronLibraryWindowService,
  target: Extract<FolderWindowTarget, { kind: 'picker' }>,
): Promise<void> {
  const toastStore = new ToastStore();
  const showError = (message: string) => {
    toastStore.show({ message, variant: 'error' });
  };
  const initialFlow = target.page === 'new' ? 'create' : 'home';
  if (initialFlow === 'home' && target.error) showError(target.error);
  const services = await registerElectronInitializationServices(bridge, windows, showError);
  renderAppRoot(
    element,
    <ServiceProvider instantiationService={services}>
      <FolderInitializationApp
        initialFlow={initialFlow}
        initialFolder={target.selectedFolder}
        initialError={initialFlow === 'home' ? undefined : target.error}
        toastStore={toastStore}
      />
    </ServiceProvider>,
    reportFrontendError,
  );
}
