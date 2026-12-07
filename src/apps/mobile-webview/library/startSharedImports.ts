import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { parseHttpUrl } from '@/core/webpageUrl';
import { desktopWebpagePath } from '@/library/services/desktop-routes/desktopRoutes';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { INavigationService } from '@/library/workbench/navigation/navigationService';
import { IMobileRouterService } from '@/mobile/services/router/mobileRouterService';
import { mobileReaderPath } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  webpageSaveCountBucket,
} from '@/platform/analytics/common/analyticsEvents';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { ILibraryService } from '@/services/library/common/libraryService';
import { ICommandService } from '@hamsterbase/foundation/commands';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import type { WebpageId } from '@/core/domainTypes';

/** 只在正常资料库完成挂载后启动。依次确认每个文件，失败时保留当前及后续项目。 */
export function startSharedImports(
  services: IInstantiationService,
  host: MobileHost,
  canImport: () => boolean,
) {
  const [pages, library, imports, analytics] = services.invokeFunction(
    (a) =>
      [
        a.get(IWebpageService),
        a.get(ILibraryService),
        a.get(IWebImportHost),
        a.get(IAnalyticsService),
      ] as const,
  );
  // 剪贴板链接已在资料库中时视为已处理，不再提示保存。
  const skipSavedLink = () => {
    const url = imports.candidate?.url;
    if (url && pages.getState().items.some((item) => parseHttpUrl(item.url) === url))
      imports.dismiss();
  };
  imports.onDidChange(skipSavedLink);
  pages.onDidChange(skipSavedLink);
  const queue = imports.native?.sharedBookmarks;
  const notify = (message: string, id?: WebpageId, error = false) =>
    services.invokeFunction((a) => {
      const variant = error ? 'error' : 'success';
      const label = localize('import.view');
      if (host.isIPad) {
        const nav = a.get(INavigationService);
        void a.get(ICommandService).executeCommand(SHOW_TOAST_COMMAND_ID, {
          message,
          variant,
          action: id && {
            label,
            onClick: () => void nav.navigate(desktopWebpagePath(id)),
          },
        });
      } else {
        const nav = a.get(IMobileRouterService);
        a.get(IMobileToastService).show({
          message,
          variant,
          action: id
            ? {
                label,
                run: () => nav.navigate(mobileReaderPath(id)),
              }
            : undefined,
        });
      }
    });
  let tail = Promise.resolve();
  const ready = () => canImport() && library.getState().phase === 'ready';
  const check = () => {
    if (!ready()) return;
    void imports.checkClipboard();
    if (!queue) return;
    tail = tail
      .then(async () => {
        let count = 0;
        let last: WebpageId | undefined;
        let failure: string | undefined;
        try {
          for (const item of await queue.list()) {
            if (!ready()) break;
            const saved = await pages.importUrl(item, 'share');
            await queue.remove(item.name);
            last = saved.id;
            if (!saved.duplicate) count++;
          }
        } catch (error) {
          failure = errorMessage(error);
        }
        if (count > 0) {
          analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
            source: 'share',
            format: 'bookmark',
            count_bucket: webpageSaveCountBucket(count),
          });
        }
        const summary = count ? localize('import.sharedSaved', { count }) : '';
        if (summary || failure || last)
          notify(
            [summary, failure].filter(Boolean).join(' · ') || localize('import.duplicate'),
            last,
            !!failure,
          );
      })
      .catch((error) => notify(errorMessage(error), undefined, true));
  };
  check();
  host.onClipboardFocus?.(() => {
    if (ready()) void imports.checkClipboard();
  });
  host.onActiveChange((active) => {
    if (active) check();
  });
  return () => tail;
}
