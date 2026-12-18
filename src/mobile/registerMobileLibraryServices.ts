import { IMobileAppUpdateService } from '@/platform/app-update/common/mobileAppUpdateService';
import { BrowserMobileAppUpdateService } from '@/platform/app-update/browser/BrowserMobileAppUpdateService';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { BrowserWebImportHost } from '@/platform/web-import/browser/BrowserWebImportHost';
import {
  InstantiationService,
  ServiceCollection,
  SyncDescriptor,
} from '@hamsterbase/foundation/instantiation';
import {
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import { BrowserClientIdService } from '@/platform/client-id/browser/BrowserClientIdService';
import { IClientIdService } from '@/platform/client-id/common/clientIdService';
import { BrowserPreferencesService } from '@/platform/preferences/browser/BrowserPreferencesService';
import { MemoryLocalCacheService } from '@/platform/local-cache/browser/MemoryLocalCacheService';
import { IndexedDbLocalCacheService } from '@/platform/local-cache/browser/IndexedDbLocalCacheService';
import { ILocalCacheService } from '@/platform/local-cache/common/localCacheService';
import { BrowserTranslationService } from '@/services/translation/browser/BrowserTranslationService';
import { ITranslationService } from '@/services/translation/common/translationService';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { BrowserAnalyticsService } from '@/platform/analytics/browser/BrowserAnalyticsService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ILibraryNavigationService,
  type LibraryNavigationService,
} from '@/services/library-navigation/common/libraryNavigationService';
import { BrowserLibraryService } from '@/services/library/browser/browserLibraryService';
import { BrowserAccountService } from '@/services/account/browser/BrowserAccountService';
import { IAccountService } from '@hamsterbase/account';
import { ILibraryService } from '@/services/library/common/libraryService';
import { BrowserSmartViewService } from '@/services/smart-view/browser/browserSmartViewService';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { ISynapseService, type SynapseService } from '@/services/synapse/common/synapseService';
import { BrowserEbookService } from '@/services/ebook/browser/BrowserEbookService';
import { IEbookService } from '@/services/ebook/common/ebookService';
import { BrowserWebpageService } from '@/services/webpage/browser/browserWebpageService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { BrowserMobileBrowsingService } from '@/mobile/services/browsing/BrowserMobileBrowsingService';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { IMobileLaunch, type MobileLaunch } from '@/mobile/services/launch/mobileLaunch';
import { BrowserMobileReaderService } from '@/mobile/services/reader/BrowserMobileReaderService';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { BrowserMobileRouterService } from '@/mobile/services/router/BrowserMobileRouterService';
import { IMobileRouterService } from '@/mobile/services/router/mobileRouterService';
import { BrowserMobileScrollRestorationService } from '@/mobile/services/scroll/BrowserMobileScrollRestorationService';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { BrowserMobileToastService } from '@/mobile/services/toast/BrowserMobileToastService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';

import { IMobileHostService } from './services/host/mobileHostService';

/** 构建移动端资料库应用的独立 DI 容器。 */
export function registerMobileLibraryServices(
  launch: MobileLaunch,
  synapse: SynapseService,
  navigation: LibraryNavigationService,
  clipboard: ClipboardService,
  registerHost?: (services: ServiceCollection) => void,
) {
  const services = new ServiceCollection();
  services.set(ILibraryNavigationService, navigation);
  services.set(IClipboardService, clipboard);
  if (!services.has(IWebImportHost)) services.set(IWebImportHost, new BrowserWebImportHost());
  if (!services.has(IMobileAppUpdateService))
    services.set(IMobileAppUpdateService, new BrowserMobileAppUpdateService());
  services.set(IClientIdService, new BrowserClientIdService());
  services.set(IPreferencesService, new BrowserPreferencesService('mobile'));
  services.set(IAnalyticsService, new BrowserAnalyticsService());
  services.set(IMobileLaunch, launch);
  services.set(IAccountService, new SyncDescriptor(BrowserAccountService));
  services.set(ISynapseService, synapse);
  services.set(
    ILocalCacheService,
    launch.mode === 'experience' ? new MemoryLocalCacheService() : new IndexedDbLocalCacheService(),
  );
  services.set(ITranslationService, new SyncDescriptor(BrowserTranslationService));
  services.set(ILibraryService, new SyncDescriptor(BrowserLibraryService));
  services.set(ISmartViewService, new SyncDescriptor(BrowserSmartViewService));
  services.set(IWebpageService, new SyncDescriptor(BrowserWebpageService));
  services.set(IEbookService, new SyncDescriptor(BrowserEbookService));
  services.set(IMobileRouterService, new SyncDescriptor(BrowserMobileRouterService));
  services.set(
    IMobileScrollRestorationService,
    new SyncDescriptor(BrowserMobileScrollRestorationService),
  );
  services.set(IMobileToastService, new SyncDescriptor(BrowserMobileToastService));
  services.set(IMobileBrowsingService, new SyncDescriptor(BrowserMobileBrowsingService));
  services.set(IMobileReaderService, new SyncDescriptor(BrowserMobileReaderService));
  services.set(IMobileHostService, {
    openExternal: (url) => {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
  });
  registerHost?.(services);
  return new InstantiationService(services, true);
}
