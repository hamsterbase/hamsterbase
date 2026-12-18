import { Toaster, type ToastStore } from '@hamsterbase-modules/ui';
import { useCallback, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { CreateFolderPage } from '../pages/CreateFolderPage/CreateFolderPage';
import { FolderPickerPage } from '../pages/FolderPickerPage/FolderPickerPage';
import { RestoreFolderPage } from '../pages/RestoreFolderPage/RestoreFolderPage';
import type { FolderDraft } from '../shared/folderDraft';
import { useFolderOperation } from '../shared/hooks/useFolderOperation';

type FolderFlow = 'home' | 'create' | 'restore';

/** 选库窗口：资料库列表、新建与恢复三个页面。 */
export function FolderInitializationApp({
  initialFlow,
  initialFolder,
  initialError,
  toastStore,
}: {
  initialFlow: FolderFlow;
  initialFolder?: string;
  initialError?: string;
  toastStore: ToastStore;
}) {
  const [flow, setFlow] = useState<FolderFlow>(initialFlow);
  const [draft, setDraft] = useState<FolderDraft>({
    name: '',
    folder: initialFolder ?? '',
  });
  const showError = useCallback(
    (message: string) => {
      toastStore.show({ message, variant: 'error' });
    },
    [toastStore],
  );
  const [startupError, setStartupError] = useState(flow === 'home' ? undefined : initialError);
  const picker = useFolderOperation(undefined, showError);
  const navigate = (next: FolderFlow) => {
    setStartupError(undefined);
    picker.setError(undefined);
    setFlow(next);
  };
  return (
    <>
      <div className="hb-macos-titlebar fixed inset-x-0 top-0 z-10" aria-hidden />
      {flow === 'home' ? (
        <FolderPickerPage
          onCreate={() => navigate('create')}
          onRestore={() => navigate('restore')}
          operation={picker}
        />
      ) : flow === 'create' ? (
        <CreateFolderPage
          draft={draft}
          changeDraft={setDraft}
          initialError={startupError}
          onBack={() => navigate('home')}
        />
      ) : (
        <RestoreFolderPage
          draft={draft}
          changeDraft={setDraft}
          initialError={startupError}
          onBack={() => navigate('home')}
        />
      )}
      <Toaster closeLabel={localize('common.close')} store={toastStore} />
    </>
  );
}
