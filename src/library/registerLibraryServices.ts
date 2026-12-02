import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { BrowserWebImportHost } from '@/platform/web-import/browser/BrowserWebImportHost';
import { BrowserClientIdService } from '@/platform/client-id/browser/BrowserClientIdService';
import { downloadFile } from '@/base/browser/downloadFile';
import { NoopExtensionHostService } from '@/platform/chrome-extension/browser/ChromeExtensionHost';
import { IExtensionHostService } from '@/platform/chrome-extension/common/extensionHost';
import { IFileDownloadService } from '@/platform/file-download/common/fileDownloadService';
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
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import {
  ILibraryNavigationService,
  type LibraryNavigationService,
} from '@/services/library-navigation/common/libraryNavigationService';
import { BrowserCommandService } from '@/services/command/browser/browserCommandService';
import { BrowserAccountService } from '@/services/account/browser/BrowserAccountService';
import { IAccountService } from '@/services/account/common/accountService';
import { BrowserKeybindingService } from '@/services/keybinding/browser/browserKeybindingService';
import { BrowserLibraryService } from '@/services/library/browser/browserLibraryService';
import { ILibraryService } from '@/services/library/common/libraryService';
import { ISynapseService, type SynapseService } from '@/services/synapse/common/synapseService';
import { BrowserSmartViewService } from '@/services/smart-view/browser/browserSmartViewService';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { BrowserWebpageService } from '@/services/webpage/browser/browserWebpageService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { BrowserWebpageListNavigationService } from '@/library/services/webpage-list/browser/browserWebpageListNavigationService';
import { IWebpageListNavigationService } from '@/library/services/webpage-list/common/webpageListNavigationService';
import { ILibraryLaunch, type LibraryLaunch } from '@/library/services/startup/libraryLaunch';
import { BrowserNavigationService } from '@/library/workbench/navigation/BrowserNavigationService';
import { INavigationService } from '@/library/workbench/navigation/navigationService';
import {
  IDesktopOverlayService,
  WorkbenchDesktopOverlayService,
} from '@/library/workbench/overlay/desktopOverlayService';
import { BrowserWebpageBrowsingService } from '@/library/services/webpage-browsing/BrowserWebpageBrowsingService';
import { IWebpageBrowsingService } from '@/library/services/webpage-browsing/webpageBrowsingService';
import { BrowserWebpageInteractionService } from '@/library/services/webpage-interaction/BrowserWebpageInteractionService';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import { BrowserAnnotationSummaryService } from '@/library/services/annotation-summary/BrowserAnnotationSummaryService';
import { IAnnotationSummaryService } from '@/library/services/annotation-summary/annotationSummaryService';
import { BrowserLayoutService } from '@/library/workbench/layout/BrowserLayoutService';
import { ILayoutService } from '@/library/workbench/layout/layoutService';
import { BrowserViewsService } from '@/library/workbench/views/BrowserViewsService';
import { IViewsService } from '@/library/workbench/views/viewsService';
import { BrowserMenuService } from '@/library/workbench/actions/BrowserMenuService';
import { IMenuService } from '@/library/workbench/actions/menuService';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { ContextKeyService, IContextKeyService } from '@hamsterbase/foundation/contextkey';
import {
  InstantiationService,
  ServiceCollection,
  SyncDescriptor,
} from '@hamsterbase/foundation/instantiation';
import { IKeybindingService } from '@hamsterbase/foundation/keybinding';

/** 按运行模式构建本应用的 service 集合；业务代码不判断当前模式。 */
export function registerLibraryServices(
  launch: LibraryLaunch,
  synapse: SynapseService,
  navigation: LibraryNavigationService,
  clipboard: ClipboardService,
  services = new ServiceCollection(),
) {
  services.set(ILibraryNavigationService, navigation);
  services.set(IClipboardService, clipboard);
  if (!services.has(IWebImportHost)) services.set(IWebImportHost, new BrowserWebImportHost());
  if (!services.has(IFileDownloadService))
    services.set(IFileDownloadService, { save: downloadFile });
  if (!services.has(IExtensionHostService))
    services.set(IExtensionHostService, new NoopExtensionHostService());
  services.set(IClientIdService, new BrowserClientIdService());
  services.set(IPreferencesService, new BrowserPreferencesService());
  services.set(IAnalyticsService, new BrowserAnalyticsService());
  services.set(ILibraryLaunch, launch);
  // 基础 service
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
  services.set(ICommandService, new SyncDescriptor(BrowserCommandService));
  services.set(IKeybindingService, new SyncDescriptor(BrowserKeybindingService, [document.body]));
  // workbench
  services.set(IContextKeyService, new SyncDescriptor(ContextKeyService));
  services.set(INavigationService, new SyncDescriptor(BrowserNavigationService));
  services.set(IDesktopOverlayService, new SyncDescriptor(WorkbenchDesktopOverlayService));
  services.set(ILayoutService, new SyncDescriptor(BrowserLayoutService));
  services.set(IViewsService, new SyncDescriptor(BrowserViewsService));
  services.set(IMenuService, new SyncDescriptor(BrowserMenuService));
  // 页面 service
  services.set(
    IWebpageListNavigationService,
    new SyncDescriptor(BrowserWebpageListNavigationService),
  );
  services.set(IWebpageBrowsingService, new SyncDescriptor(BrowserWebpageBrowsingService));
  services.set(IWebpageInteractionService, new SyncDescriptor(BrowserWebpageInteractionService));
  services.set(IAnnotationSummaryService, new SyncDescriptor(BrowserAnnotationSummaryService));
  return new InstantiationService(services, true);
}
