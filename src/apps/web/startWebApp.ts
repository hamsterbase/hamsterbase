import { DESKTOP_WEBPAGE_ROUTE } from '@/library/services/desktop-routes/desktopRoutes';
import {
  MOBILE_COLLECTION_ROUTE,
  MOBILE_READER_ROUTE,
  MOBILE_EBOOK_ROUTE,
  MOBILE_VIEW_EDIT_ROUTE,
  MOBILE_VIEW_ROUTE,
} from '@/mobile/services/routes/mobileRoutes';
import { BrowserAnalytics } from '@/platform/analytics/browser/BrowserAnalytics';
import { isMobileWebEntry } from '@/platform/analytics/browser/routeTemplate';
import { isChromeExtensionEnvironment } from '@/platform/chrome-extension/common/chromeApi';
import {
  isGoogleOAuthCallbackPath,
  renderGoogleOAuthCallbackPage,
} from './handleGoogleOAuthCallback';
import { LibraryInitialization } from './services/LibraryInitialization';
import { BrowserLaunchService, EXTENSION_RETURN_HASH_KEY } from './services/BrowserLaunchService';

function preserveExtensionClipHash(): void {
  const hash = window.location.hash;
  if (!hash || (!hash.includes('clip=') && !hash.includes('/desktop/webpages/library'))) return;
  try {
    window.sessionStorage.setItem(EXTENSION_RETURN_HASH_KEY, hash);
  } catch {
    // 忽略存储受限环境。
  }
}

export async function startWebApp(element: HTMLElement): Promise<void> {
  const extension = isChromeExtensionEnvironment();
  if (!extension && isGoogleOAuthCallbackPath()) {
    renderGoogleOAuthCallbackPage(element);
    return;
  }
  const mobile = !extension && isMobileWebEntry();
  if (!extension) {
    new BrowserAnalytics(mobile ? 'mobile-web' : 'web', [
      DESKTOP_WEBPAGE_ROUTE,
      MOBILE_READER_ROUTE,
      MOBILE_EBOOK_ROUTE,
      MOBILE_COLLECTION_ROUTE,
      MOBILE_VIEW_ROUTE,
      MOBILE_VIEW_EDIT_ROUTE,
    ]).start();
  }
  const launch = new BrowserLaunchService(new LibraryInitialization());
  const target = await launch.resolve();
  if (mobile) {
    if (target) {
      const { mountWebMobileLibraryApp } = await import('./mobile/mountWebMobileLibraryApp');
      await mountWebMobileLibraryApp(element, target, launch);
    } else {
      const { mountWebMobileInitializationApp } =
        await import('./mobile/mountWebMobileInitializationApp');
      mountWebMobileInitializationApp(element, launch);
    }
    return;
  }
  if (target) {
    const { mountWebLibraryApp } = await import('./library/mountWebLibraryApp');
    await mountWebLibraryApp(element, target, launch, extension);
  } else {
    if (extension) preserveExtensionClipHash();
    const { mountWebInitializationApp } =
      await import('./initialization/mountWebInitializationApp');
    mountWebInitializationApp(element, launch, extension);
  }
}
