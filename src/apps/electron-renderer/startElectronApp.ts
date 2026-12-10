import { ElectronLibraryWindowService } from './services/window/ElectronLibraryWindowService';
import { refreshBrowserTheme } from '@/base/browser/browserPreferences';
import { DESKTOP_WEBPAGE_ROUTE } from '@/library/services/desktop-routes/desktopRoutes';
import { BrowserAnalytics } from '@/platform/analytics/browser/BrowserAnalytics';
import type { ElectronBridge } from '@/electron/common/electronBridge';

export async function startElectronApp(
  element: HTMLElement,
  bridge: ElectronBridge,
): Promise<void> {
  if (bridge.runtime.os === 'macos') {
    const syncMacosTitlebar = (fullScreen: boolean) => {
      if (fullScreen) delete document.documentElement.dataset.macosTitlebar;
      else document.documentElement.dataset.macosTitlebar = 'true';
    };
    syncMacosTitlebar(false);
    const disposeFullScreen = bridge.window.onFullScreenChange(syncMacosTitlebar);
    window.addEventListener('pagehide', disposeFullScreen, { once: true });
    void bridge.window.isFullScreen().then(syncMacosTitlebar, () => undefined);
  }
  // 开发和测试直接运行未打包的 Electron，只有正式安装包上报访问统计。
  if (bridge.runtime.packaged)
    new BrowserAnalytics(
      bridge.runtime.os,
      [DESKTOP_WEBPAGE_ROUTE],
      bridge.runtime.version,
    ).start();
  window.addEventListener('storage', (event) => {
    if (event.key === 'theme') refreshBrowserTheme();
    if (event.key === 'language') window.location.reload();
  });
  const windows = new ElectronLibraryWindowService(bridge);
  windows.onTargetChanged(() => window.location.reload());
  const target = await windows.resolveTarget();
  if (target.kind === 'picker') {
    const { mountElectronInitializationApp } =
      await import('./initialization/mountElectronInitializationApp');
    await mountElectronInitializationApp(element, bridge, windows, target);
  } else {
    const { mountElectronLibraryApp } = await import('./library/mountElectronLibraryApp');
    await mountElectronLibraryApp(element, bridge, windows, target);
  }
}
