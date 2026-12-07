import { BrowserAnalyticsService } from '@/platform/analytics/browser/BrowserAnalyticsService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { BrowserPreferencesService } from '@/platform/preferences/browser/BrowserPreferencesService';
import { BrowserAccountService } from '@/services/account/browser/BrowserAccountService';
import { IAccountService } from '@/services/account/common/accountService';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { ElectronClipboardService } from '../services/clipboard/ElectronClipboardService';
import { ElectronRecentFolderActions } from '../services/folder-selection/ElectronRecentFolderActions';
import { InstantiationService, ServiceCollection } from '@hamsterbase/foundation/instantiation';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { ElectronLibraryWindowService } from '../services/window/ElectronLibraryWindowService';
import { ElectronFolderSelectionService } from '../services/folder-selection/ElectronFolderSelectionService';
import {
  IFolderSelectionService,
  IRecentFolderActions,
} from '../services/folder-selection/folderSelectionService';
import { ElectronFolderCreationService } from './services/folder-creation/ElectronFolderCreationService';
import { IFolderCreationService } from './services/folder-creation/folderCreationService';

export async function registerElectronInitializationServices(
  bridge: ElectronBridge,
  windows: ElectronLibraryWindowService,
  onError?: (message: string) => void,
) {
  const services = new ServiceCollection();
  const analytics = new BrowserAnalyticsService();
  services.set(IAnalyticsService, analytics);
  services.set(IAccountService, new BrowserAccountService(analytics));
  const selection = new ElectronFolderSelectionService(bridge, onError);
  services.set(IPreferencesService, new BrowserPreferencesService());
  services.set(IClipboardService, new ElectronClipboardService(bridge));
  services.set(IFolderSelectionService, selection);
  services.set(IRecentFolderActions, new ElectronRecentFolderActions(bridge, windows));
  services.set(IFolderCreationService, new ElectronFolderCreationService(bridge, analytics));
  // 读完最近列表再渲染，首屏直接显示侧栏，不把加载中的空列表当成「无最近资料库」。
  await selection.refresh();
  return new InstantiationService(services, true);
}
