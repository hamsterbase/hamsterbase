import { DESKTOP_WEBPAGE_ROUTE } from '@/library/services/desktop-routes/desktopRoutes';
import { MOBILE_READER_ROUTE } from '@/mobile/services/routes/mobileRoutes';
import { BrowserAnalytics } from '@/platform/analytics/browser/BrowserAnalytics';
import { LibraryInitialization } from './services/LibraryInitialization';
import { BrowserLaunchService } from './services/BrowserLaunchService';

function isMobileEntry(): boolean {
  const { pathname } = window.location;
  if (pathname === '/mobile' || pathname.startsWith('/mobile/')) return true;
  if (pathname !== '/') return false;
  const userAgent = navigator.userAgent;
  return (
    !/ipad/i.test(userAgent) &&
    /android|iphone|ipod|mobile|webos|blackberry|iemobile|opera mini/i.test(userAgent)
  );
}

export async function startWebApp(element: HTMLElement): Promise<void> {
  const mobile = isMobileEntry();
  new BrowserAnalytics(mobile ? 'mobile-web' : 'web', [
    DESKTOP_WEBPAGE_ROUTE,
    MOBILE_READER_ROUTE,
  ]).start();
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
    await mountWebLibraryApp(element, target, launch);
  } else {
    const { mountWebInitializationApp } =
      await import('./initialization/mountWebInitializationApp');
    mountWebInitializationApp(element, launch);
  }
}
