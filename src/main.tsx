import '@/base/compat/installWebViewCompat';
import '@/base/locales/browser/config';
import '@/base/styles/preflight.css';
import '@hamsterbase-modules/ui/styles.css';
import './app.css';
import 'virtual:uno.css';
import { initializeBrowserPreferences } from '@/base/browser/browserPreferences';
import { localize } from '@/base/locales/nls';
import { restrictReaderFrameNavigation } from '@hamsterbase-modules/webpage-reader';
import { ensureLoroReady } from '@/core/ensureLoroReady';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import { reportStartupFailure } from '@/platform/analytics/browser/BrowserErrorReporter';
import {
  isMobileWebEntry,
  isSupportedWebAnalyticsLocation,
} from '@/platform/analytics/browser/routeTemplate';
import { isChromeExtensionEnvironment } from '@/platform/chrome-extension/common/chromeApi';
import { capacitorMobilePlatform } from '@/platform/mobile-host/capacitor/capacitorMobilePlatform';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import { getHarmonyBridge } from '@/platform/mobile-host/harmony/harmonyBridge';
import {
  FREE_LIBRARY_LIMIT,
  setFreeLibraryLimit,
} from '@/services/library/common/freeLibraryLimit';
import { createRoot } from 'react-dom/client';
import { StartupError } from './StartupError/StartupError';

async function bootstrap(): Promise<void> {
  const element = document.querySelector<HTMLElement>('#root');
  let bridge: ElectronBridge | undefined;
  let mobilePlatform: ReturnType<typeof capacitorMobilePlatform>;
  let mobileHost: MobileHost | undefined;
  let harmonyDetected = false;

  try {
    bridge = (window as Window & { hamsterbaseDesktop?: ElectronBridge }).hamsterbaseDesktop;
    mobilePlatform = capacitorMobilePlatform();
    const harmony = getHarmonyBridge();
    harmonyDetected = Boolean(harmony);

    initializeBrowserPreferences();
    restrictReaderFrameNavigation();
    // 仅允许测试注入更小的免费上限，避免在生产环境中绕过资料库限制。
    const freeLibraryLimit = (window as Window & { hamsterbaseFreeWebpageLimit?: unknown })
      .hamsterbaseFreeWebpageLimit;
    if (
      typeof freeLibraryLimit === 'number' &&
      Number.isInteger(freeLibraryLimit) &&
      freeLibraryLimit > 0 &&
      freeLibraryLimit < FREE_LIBRARY_LIMIT
    ) {
      setFreeLibraryLimit(freeLibraryLimit);
    }
    if (!element) throw new Error(localize('error.mountNodeMissing'));

    if (bridge) {
      const { startElectronApp } = await import('@/apps/electron-renderer/startElectronApp');
      await startElectronApp(element, bridge);
    } else if (mobilePlatform) {
      await ensureLoroReady();
      const [{ createCapacitorMobileHost }, { startMobileWebviewApp }] = await Promise.all([
        import('@/platform/mobile-host/capacitor/CapacitorMobileHost'),
        import('@/apps/mobile-webview/startMobileWebviewApp'),
      ]);
      mobileHost = await createCapacitorMobileHost(mobilePlatform);
      await startMobileWebviewApp(element, mobileHost);
    } else if (harmony) {
      await ensureLoroReady();
      const [{ createHarmonyMobileHost }, { startMobileWebviewApp }] = await Promise.all([
        import('@/platform/mobile-host/harmony/HarmonyMobileHost'),
        import('@/apps/mobile-webview/startMobileWebviewApp'),
      ]);
      mobileHost = await createHarmonyMobileHost(harmony);
      await startMobileWebviewApp(element, mobileHost);
    } else {
      await ensureLoroReady();
      const { startWebApp } = await import('@/apps/web/startWebApp');
      await startWebApp(element);
    }
  } catch (cause) {
    if (element) {
      const container = document.createElement('div');
      element.replaceChildren(container);
      createRoot(container).render(<StartupError cause={cause} />);
    }
    if (bridge) {
      if (bridge.runtime.packaged) {
        reportStartupFailure(cause, bridge.runtime.os, bridge.runtime.version);
      }
    } else if (mobilePlatform || window.location.protocol === 'capacitor:') {
      if (
        mobileHost &&
        !mobileHost.debug &&
        (mobileHost.platform === 'android' || mobileHost.platform === 'ios')
      ) {
        reportStartupFailure(cause, mobileHost.platform, mobileHost.version);
      }
    } else if (
      !harmonyDetected &&
      !isChromeExtensionEnvironment() &&
      isSupportedWebAnalyticsLocation()
    ) {
      reportStartupFailure(cause, isMobileWebEntry() ? 'mobile-web' : 'web');
    }
  }
}

void bootstrap();
