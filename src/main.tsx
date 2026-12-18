import '@/base/locales/browser/config';
import './app.css';
import { initializeBrowserPreferences } from '@/base/browser/browserPreferences';
import { localize } from '@/base/locales/nls';
import { restrictReaderFrameNavigation } from '@/base/webpage-reader/readerFrame';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import { capacitorMobilePlatform } from '@/platform/mobile-host/capacitor/capacitorMobilePlatform';
import { getHarmonyBridge } from '@/platform/mobile-host/harmony/harmonyBridge';
import { createRoot } from 'react-dom/client';
import { StartupError } from './StartupError/StartupError';

initializeBrowserPreferences();
restrictReaderFrameNavigation();
const element = document.querySelector<HTMLElement>('#root');
try {
  if (!element) throw new Error(localize('error.mountNodeMissing'));
  const bridge = (window as Window & { hamsterbaseDesktop?: ElectronBridge }).hamsterbaseDesktop;
  const mobilePlatform = capacitorMobilePlatform();
  const harmony = getHarmonyBridge();
  if (bridge) {
    const { startElectronApp } = await import('@/apps/electron-renderer/startElectronApp');
    await startElectronApp(element, bridge);
  } else if (mobilePlatform) {
    const [{ createCapacitorMobileHost }, { startMobileWebviewApp }] = await Promise.all([
      import('@/platform/mobile-host/capacitor/CapacitorMobileHost'),
      import('@/apps/mobile-webview/startMobileWebviewApp'),
    ]);
    await startMobileWebviewApp(element, await createCapacitorMobileHost(mobilePlatform));
  } else if (harmony) {
    const [{ createHarmonyMobileHost }, { startMobileWebviewApp }] = await Promise.all([
      import('@/platform/mobile-host/harmony/HarmonyMobileHost'),
      import('@/apps/mobile-webview/startMobileWebviewApp'),
    ]);
    await startMobileWebviewApp(element, await createHarmonyMobileHost(harmony));
  } else {
    const { startWebApp } = await import('@/apps/web/startWebApp');
    await startWebApp(element);
  }
} catch (cause) {
  if (element) {
    const container = document.createElement('div');
    element.replaceChildren(container);
    createRoot(container).render(<StartupError cause={cause} />);
  }
}
