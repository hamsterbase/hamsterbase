import { useId, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { SMART_VIEW_SCHEMA_VERSION, type SmartView } from '@/core/smartViewModels';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import {
  MOBILE_LIBRARY_PATH,
  mobileViewPath,
  type MobileViewEditLocationState,
} from '@/mobile/services/routes/mobileRoutes';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileViewEditorForm } from './components/MobileViewEditorForm/MobileViewEditorForm';

/** 移动端新建与编辑智能视图页面：保存新建视图后直达该视图列表，保存编辑后回退。 */
export function ViewEditorPage() {
  const { viewId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const formId = useId();
  const smartViewService = useService(ISmartViewService);
  const webpageService = useService(IWebpageService);
  useWatchEvent(smartViewService.onDidChange);
  useWatchEvent(webpageService.onDidChange);

  const [busy, setBusy] = useState(false);
  const lastOriginalRef = useRef<SmartView>(undefined);

  const isEditMode = viewId !== undefined;
  const smartViewState = smartViewService.getState();
  const webpageState = webpageService.getState();
  const matchedOriginal = isEditMode
    ? smartViewState.views.find((candidate) => candidate.id === viewId)
    : undefined;
  if (matchedOriginal) lastOriginalRef.current = matchedOriginal;
  // 本机删除写入完成到 POP 回退动画提交之间保留当前视图快照，避免触发缺失重定向冲掉资料库滚动记忆。
  const original =
    matchedOriginal ??
    (isEditMode && busy && lastOriginalRef.current?.id === viewId
      ? lastOriginalRef.current
      : undefined);
  const waitingForInitialSync =
    isEditMode &&
    (!smartViewState.ready ||
      (!original &&
        (Boolean(smartViewState.syncing) ||
          webpageState.phase === 'loading' ||
          webpageState.phase === 'syncing')));

  if (waitingForInitialSync) {
    return (
      <main className="m-page" data-testid="mobile-view-editor-page">
        <MobileTopBar backTo={MOBILE_LIBRARY_PATH} title={localize('view.editTitle')} />
        <MobileSkeleton rows={4} />
      </main>
    );
  }

  if (isEditMode && (!original || original.schemaVersion > SMART_VIEW_SCHEMA_VERSION)) {
    return <Navigate replace to={MOBILE_LIBRARY_PATH} />;
  }

  const fromViewPage =
    (location.state as MobileViewEditLocationState | null | undefined)?.fromViewPage === true;
  const backTo = original ? mobileViewPath(original.id) : MOBILE_LIBRARY_PATH;

  const handleSaved = (savedId: string, created: boolean) => {
    if (created) {
      void navigate(mobileViewPath(savedId), { replace: true });
      return;
    }
    const index: unknown = window.history.state?.idx;
    if (typeof index === 'number' && index > 0) void navigate(-1);
    else void navigate(mobileViewPath(savedId), { replace: true });
  };

  const handleDeleted = () => {
    const index: unknown = window.history.state?.idx;
    if (typeof index === 'number' && index > 0) {
      void navigate(fromViewPage && index >= 2 ? -2 : -1);
    } else {
      void navigate(MOBILE_LIBRARY_PATH, { replace: true });
    }
  };

  return (
    <main className="m-page has-bottom-bar" data-testid="mobile-view-editor-page">
      <MobileTopBar
        backTo={backTo}
        backDisabled={busy}
        title={localize(original ? 'view.editTitle' : 'view.add')}
      />
      <MobileViewEditorForm
        key={original?.id ?? 'new'}
        formId={formId}
        original={original}
        onBusyChange={setBusy}
        onSaved={handleSaved}
        onDeleted={handleDeleted}
      />
    </main>
  );
}
