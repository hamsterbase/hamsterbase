import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { RouterProvider } from 'react-router';
import { localize } from '@/base/locales/nls';
import { renderAppRoot } from '@/base/react/renderAppRoot';
import { ServiceProvider } from '@/base/react/useService';
import { reportFrontendError } from '@/platform/analytics/common/errorReporter';
import { createMemoryStorageConnection } from '@/core/storageConnection';
import { ILibraryService } from '@/services/library/common/libraryService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { seedMobileExperienceLibrary } from '@/mobile/services/experience/seedMobileExperienceLibrary';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { IMobileLaunch } from '@/mobile/services/launch/mobileLaunch';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { IMobileRouterService } from '@/mobile/services/router/mobileRouterService';
import { MobileSyncTriggers } from '@/mobile/services/sync/mobileSyncTriggers';
import { createMobileLibraryRouter } from '@/mobile/view/MobileLibraryApp/createMobileLibraryRouter';

/** 挂载移动端资料库应用：首屏前恢复会话，体验模式注入示例阅读内容，连接路由并启动后台同步监听。 */
export async function mountMobileLibraryApp(
  element: HTMLElement,
  services: IInstantiationService,
): Promise<void> {
  const router = createMobileLibraryRouter();
  const { launch, libraryService, webpageService } = services.invokeFunction((accessor) => ({
    launch: accessor.get(IMobileLaunch),
    libraryService: accessor.get(ILibraryService),
    webpageService: accessor.get(IWebpageService),
  }));
  if (launch.mode === 'normal') {
    await libraryService.openLibrary(launch.library);
  } else {
    await libraryService.createLibrary({
      name: localize('experience.libraryName'),
      storage: createMemoryStorageConnection({
        displayName: localize('experience.title'),
      }),
    });
    await seedMobileExperienceLibrary(webpageService);
  }
  services.invokeFunction((accessor) => {
    accessor.get(IMobileRouterService).attach(router);
    // 提前实例化阅读器服务，使其立即跟随初始 URL 选择目标网页。
    accessor.get(IMobileReaderService);
  });

  renderAppRoot(
    element,
    <ServiceProvider instantiationService={services}>
      <RouterProvider router={router} useTransitions={false} />
    </ServiceProvider>,
    reportFrontendError,
  );

  if (launch.mode === 'normal') {
    window.requestAnimationFrame(() => {
      services.invokeFunction((accessor) => {
        new MobileSyncTriggers(
          accessor.get(ILibraryService),
          accessor.get(IWebpageService),
          accessor.get(IMobileRouterService),
          accessor.get(IMobileHostService),
        );
      });
    });
  }
}
