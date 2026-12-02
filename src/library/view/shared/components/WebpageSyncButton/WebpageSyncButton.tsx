import { IWebpageService } from '@/services/webpage/common/webpageService';
import { useService } from '@/base/react/useService';
import { LibrarySyncButton } from '../LibrarySyncButton/LibrarySyncButton';

export function WebpageSyncButton() {
  const webpages = useService(IWebpageService);
  return <LibrarySyncButton sync={() => webpages.sync()} />;
}
