import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebpageListNavigationService } from '@/library/services/webpage-list/common/webpageListNavigationService';
import { useService } from '@/base/react/useService';

export function useWebpageListNavigation() {
  const navigationService = useService(IWebpageListNavigationService);
  useWatchEvent(navigationService.onDidChange);
  const navigationState = navigationService.getState();
  return { navigationService, navigationState };
}
