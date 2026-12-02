import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { useService } from '@/base/react/useService';

export function useWebpageState() {
  const webpageService = useService(IWebpageService);
  useWatchEvent(webpageService.onDidChange);
  const webpageState = webpageService.getState();
  return { webpageService, webpageState };
}
