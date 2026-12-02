import { InstantiationService, ServiceCollection } from '@hamsterbase/foundation/instantiation';
import { BrowserClipboardService } from '@/platform/clipboard/browser/BrowserClipboardService';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { BrowserPreferencesService } from '@/platform/preferences/browser/BrowserPreferencesService';
import { BrowserAccountService } from '@/services/account/browser/BrowserAccountService';
import { IAccountService } from '@/services/account/common/accountService';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { IMobileSetupService } from '@/mobile/services/setup/mobileSetupService';
import { BrowserMobileToastService } from '@/mobile/services/toast/BrowserMobileToastService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import type { BrowserLaunchService } from '../services/BrowserLaunchService';
import { BrowserMobileSetupService } from './services/BrowserMobileSetupService';

export function registerWebMobileInitializationServices(host: BrowserLaunchService) {
  const services = new ServiceCollection();
  services.set(IAccountService, new BrowserAccountService());
  services.set(ILibraryNavigationService, host);
  services.set(IPreferencesService, new BrowserPreferencesService('mobile'));
  services.set(IClipboardService, new BrowserClipboardService());
  services.set(IMobileToastService, new BrowserMobileToastService());
  services.set(
    IMobileSetupService,
    new BrowserMobileSetupService(
      host.libraryInitialization,
      () => host.finishInitialization(),
      () => host.enterExperience(),
    ),
  );
  return new InstantiationService(services, true);
}
