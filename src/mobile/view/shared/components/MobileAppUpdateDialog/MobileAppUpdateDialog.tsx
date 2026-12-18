import { ConfirmDialog } from '@hamsterbase-modules/ui-mobile';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { IMobileAppUpdateService } from '@/platform/app-update/common/mobileAppUpdateService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';

/** Android 新版安装包提示弹层：确认后调用系统浏览器下载 APK，取消则忽略该版本的自动提醒。 */
export function MobileAppUpdateDialog() {
  const updates = useService(IMobileAppUpdateService);
  const toast = useService(IMobileToastService);
  useWatchEvent(updates.onDidChange);
  const [opening, setOpening] = useState(false);

  const { prompt, currentVersion } = updates;
  if (!prompt) return null;

  const confirm = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await updates.acceptPrompt();
    } catch (error) {
      toast.show({ message: errorMessage(error), variant: 'error' });
    } finally {
      setOpening(false);
    }
  };

  return (
    <ConfirmDialog
      open
      loading={opening}
      title={localize('updates.available', { version: prompt.version })}
      description={
        currentVersion ? localize('updates.apkPromptDescription', { currentVersion }) : undefined
      }
      confirmLabel={localize('updates.downloadApk')}
      cancelLabel={localize('updates.ignoreVersion')}
      data-testid="mobile-app-update-dialog"
      confirmButtonProps={{ 'data-testid': 'mobile-app-update-accept' }}
      cancelButtonProps={{ 'data-testid': 'mobile-app-update-ignore' }}
      onConfirm={() => void confirm()}
      onCancel={() => updates.ignorePrompt()}
    />
  );
}
