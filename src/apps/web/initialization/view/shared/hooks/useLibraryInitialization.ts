import { useWatchEvent } from '@/base/react/useWatchEvent';
import { useService } from '@/base/react/useService';
import { IWebLibrarySetupService } from '@/apps/web/initialization/services/library-initialization/webLibrarySetupService';

/** 初始化 UI 使用的 library 配置状态与操作。 */
export function useLibraryInitialization() {
  const model = useService(IWebLibrarySetupService);
  useWatchEvent(model.onDidChange);
  const state = model.state;
  const {
    authorizeGoogleDrive,
    create,
    createGoogleDrive,
    downloadRecoveryFile,
    enterExperience,
    listGoogleDriveLibraries,
    prepare,
    refresh,
    remove,
    restore,
    restoreGoogleDrive,
  } = model;
  return {
    ...state,
    authorizeGoogleDrive,
    create,
    createGoogleDrive,
    downloadRecoveryFile,
    enterExperience,
    listGoogleDriveLibraries,
    prepare,
    refresh,
    remove,
    restore,
    restoreGoogleDrive,
  };
}
