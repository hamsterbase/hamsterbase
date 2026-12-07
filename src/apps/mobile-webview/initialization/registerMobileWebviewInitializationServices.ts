import { ServiceCollection, InstantiationService } from '@hamsterbase/foundation/instantiation';
import { IMobileSetupService } from '@/mobile/services/setup/mobileSetupService';
import { BrowserMobileToastService } from '@/mobile/services/toast/BrowserMobileToastService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { BrowserAnalyticsService } from '@/platform/analytics/browser/BrowserAnalyticsService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import {
  IMobileAppUpdateService,
  type MobileAppUpdateService,
} from '@/platform/app-update/common/mobileAppUpdateService';
import { BrowserClipboardService } from '@/platform/clipboard/browser/BrowserClipboardService';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import { BrowserPreferencesService } from '@/platform/preferences/browser/BrowserPreferencesService';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { BrowserQrCameraService } from '@/platform/qr-camera/browser/BrowserQrCameraService';
import { IQrCameraService } from '@/platform/qr-camera/common/qrCameraService';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import type { PrivateLibraryRegistry } from '../services/privateLibraryRegistry';
import { MobileWebviewNavigation } from '../services/MobileWebviewNavigation';
import { MobileWebviewSetupService } from '../services/MobileWebviewSetupService';

export function registerMobileWebviewInitializationServices(
  host: MobileHost,
  registry: PrivateLibraryRegistry,
  hasLegacyData: boolean,
  appUpdate: MobileAppUpdateService,
  error?: string,
) {
  const services = new ServiceCollection();
  const analytics = new BrowserAnalyticsService();
  const toast = new BrowserMobileToastService();
  const navigation = new MobileWebviewNavigation(
    registry,
    async () => {},
    async () => {},
  );
  services.set(IAnalyticsService, analytics);
  services.set(ILibraryNavigationService, navigation);
  services.set(IMobileAppUpdateService, appUpdate);
  services.set(IClipboardService, new BrowserClipboardService());
  services.set(IPreferencesService, new BrowserPreferencesService('mobile'));
  services.set(IMobileToastService, toast);
  services.set(IQrCameraService, new BrowserQrCameraService());
  services.set(
    IMobileSetupService,
    new MobileWebviewSetupService(
      host,
      registry,
      (save) => navigation.change(save),
      hasLegacyData,
      toast,
      analytics,
      error,
    ),
  );
  return new InstantiationService(services, true);
}
