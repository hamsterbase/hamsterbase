import { errorMessage } from '@/base/utils/error';
import { DESKTOP_WEBPAGE_ROUTE } from '@/library/services/desktop-routes/desktopRoutes';
import {
  MOBILE_COLLECTION_ROUTE,
  MOBILE_READER_ROUTE,
  MOBILE_VIEW_EDIT_ROUTE,
  MOBILE_VIEW_ROUTE,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileSetupService } from '@/mobile/services/setup/mobileSetupService';
import { setAnalyticsDefault } from '@/platform/analytics/browser/analyticsPreference';
import { BrowserAnalytics } from '@/platform/analytics/browser/BrowserAnalytics';
import { BrowserMobileAppUpdateService } from '@/platform/app-update/browser/BrowserMobileAppUpdateService';
import { IndexedDbLocalCacheService } from '@/platform/local-cache/browser/IndexedDbLocalCacheService';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import { setFreeWebpageLimit } from '@/services/webpage/common/webpageService';
import { MobileWebviewLibraryRegistry } from './services/MobileWebviewLibraryRegistry';
import { registerMobileWebviewLibraryServices } from './library/registerMobileWebviewLibraryServices';
import { registerMobileWebviewInitializationServices } from './initialization/registerMobileWebviewInitializationServices';
import { mountMobileInitializationApp } from '@/mobile/mountMobileInitializationApp';
import { mountMobileLibraryApp } from '@/mobile/mountMobileLibraryApp';

export async function startMobileWebviewApp(element: HTMLElement, host: MobileHost) {
  let handleSetupBack: (() => boolean) | undefined;
  setAnalyticsDefault(host.platform !== 'ios');
  if (host.platform === 'ios') setFreeWebpageLimit(99_999);
  if (!host.debug && (host.platform === 'android' || host.platform === 'ios'))
    new BrowserAnalytics(
      host.platform,
      [
        MOBILE_READER_ROUTE,
        MOBILE_COLLECTION_ROUTE,
        MOBILE_VIEW_ROUTE,
        MOBILE_VIEW_EDIT_ROUTE,
        DESKTOP_WEBPAGE_ROUTE,
      ],
      host.version,
    ).start();
  if (host.platform === 'android') await import('./styles/androidWindow.css');
  host.onBack(() => {
    if (element.inert) return;
    const openDialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
    const dialog =
      document.activeElement?.closest<HTMLDialogElement>('dialog[open]') ??
      openDialogs[openDialogs.length - 1];
    if (dialog) {
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    } else if (handleSetupBack?.()) {
      return;
    } else if (window.history.state?.idx > 0) window.history.back();
    else void host.minimize?.();
  });
  const appUpdate = new BrowserMobileAppUpdateService(host.appUpdate);
  const registry = await MobileWebviewLibraryRegistry.load(host.files, (scope) =>
    new IndexedDbLocalCacheService().clearScope(scope),
  );
  let error: string | undefined;
  if (registry.current) {
    try {
      const { services, storage, startImports } = await registerMobileWebviewLibraryServices(
        host,
        registry,
        registry.current,
        appUpdate,
      );
      if (host.isIPad) {
        const { mountIPadLibraryApp } = await import('./library/mountIPadLibraryApp');
        await mountIPadLibraryApp(element, services, storage, host.onActiveChange);
      } else {
        await mountMobileLibraryApp(element, services);
      }
      startImports();
      appUpdate.start(host.onActiveChange);
      return;
    } catch (cause) {
      error = errorMessage(cause);
      await registry.select();
    }
  }
  const hasLegacyData = (await host.legacyData?.detect().catch(() => false)) ?? false;
  const services = registerMobileWebviewInitializationServices(
    host,
    registry,
    hasLegacyData,
    appUpdate,
    error,
  );
  const setupService = services.invokeFunction((accessor) => accessor.get(IMobileSetupService));
  handleSetupBack = () => setupService.handleBack?.() ?? false;
  mountMobileInitializationApp(element, services);
  appUpdate.start(host.onActiveChange);
}
