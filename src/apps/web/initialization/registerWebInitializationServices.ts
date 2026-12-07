import { BrowserAnalyticsService } from '@/platform/analytics/browser/BrowserAnalyticsService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { BrowserPreferencesService } from '@/platform/preferences/browser/BrowserPreferencesService';
import { BrowserAccountService } from '@/services/account/browser/BrowserAccountService';
import { IAccountService } from '@/services/account/common/accountService';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { BrowserClipboardService } from '@/platform/clipboard/browser/BrowserClipboardService';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { InstantiationService, ServiceCollection } from '@hamsterbase/foundation/instantiation';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import type { BrowserLaunchService } from '../services/BrowserLaunchService';
import { LibraryInitializationModel } from './services/library-initialization/LibraryInitializationModel';
import { IWebLibrarySetupService } from './services/library-initialization/webLibrarySetupService';

export function registerWebInitializationServices(host: BrowserLaunchService) {
  const services = new ServiceCollection();
  const analytics = new BrowserAnalyticsService();
  services.set(IAnalyticsService, analytics);
  services.set(IAccountService, new BrowserAccountService(analytics));
  services.set(ILibraryNavigationService, host);
  services.set(IPreferencesService, new BrowserPreferencesService());
  services.set(IClipboardService, new BrowserClipboardService());
  services.set(
    IWebLibrarySetupService,
    new LibraryInitializationModel(
      host.libraryInitialization,
      () => host.finishInitialization(),
      () => host.enterExperience(),
      analytics,
    ),
  );
  return new InstantiationService(services, true);
}
