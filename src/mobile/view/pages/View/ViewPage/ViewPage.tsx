import { type ActionSheetItem } from '@hamsterbase/ui/mobile';
import { Pencil, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { SMART_VIEW_SCHEMA_VERSION } from '@/core/smartViewModels';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import {
  IMobileBrowsingService,
  type MobileViewPageState,
} from '@/mobile/services/browsing/mobileBrowsingService';
import {
  MOBILE_LIBRARY_PATH,
  mobileViewEditPath,
  mobileViewPath,
  type MobileReaderLocationState,
  type MobileViewEditLocationState,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { MobileConfirmSheet } from '@/mobile/view/shared/components/MobileConfirmSheet/MobileConfirmSheet';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileSortControl } from '@/mobile/view/shared/components/MobileSortControl/MobileSortControl';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileWebpageRow } from '@/mobile/view/shared/components/MobileWebpageRow/MobileWebpageRow';

const EMPTY_TITLES = {
  ok: 'view.noMatches',
  'unsupported-version': 'view.upgrade',
  'invalid-rule': 'view.invalid',
  'empty-rule': 'view.emptyBadge',
  'not-found': 'view.missing',
} as const;

/** 移动端智能视图二级页：展示视图命中的网页列表，支持排序、编辑与删除视图。 */
export function ViewPage() {
  const { viewId } = useParams();
  const navigate = useNavigate();
  const webpageService = useService(IWebpageService);
  const smartViewService = useService(ISmartViewService);
  const browsingService = useService(IMobileBrowsingService);
  const scrollRestorationService = useService(IMobileScrollRestorationService);

  useWatchEvent(webpageService.onDidChange);
  useWatchEvent(smartViewService.onDidChange);
  useWatchEvent(browsingService.onDidChange);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const lastPageStateRef = useRef<MobileViewPageState>(undefined);

  const locale = getCurrentLocale();
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }),
    [locale],
  );

  if (!viewId) {
    return <Navigate replace to={MOBILE_LIBRARY_PATH} />;
  }

  const webpageState = webpageService.getState();
  const smartViewState = smartViewService.getState();
  const currentPageState = browsingService.getViewPageState(viewId);
  if (currentPageState.view) lastPageStateRef.current = currentPageState;
  const { view, status, webpages, sort } =
    !currentPageState.view && deleting && lastPageStateRef.current?.view?.id === viewId
      ? lastPageStateRef.current
      : currentPageState;
  const waitingForInitialSync =
    !smartViewState.ready ||
    (!view &&
      (Boolean(smartViewState.syncing) ||
        webpageState.phase === 'loading' ||
        webpageState.phase === 'syncing'));

  if (waitingForInitialSync) {
    return (
      <main className="m-page" data-testid="mobile-view-page">
        <MobileTopBar backTo={MOBILE_LIBRARY_PATH} />
        <MobileSkeleton rows={5} />
      </main>
    );
  }

  if (!view || status === 'not-found') {
    return <Navigate replace to={MOBILE_LIBRARY_PATH} />;
  }

  const title = view.name.trim() || localize('view.untitled');
  const description = view.description.trim();
  const editable = view.schemaVersion <= SMART_VIEW_SCHEMA_VERSION;
  const scope = { kind: 'view', viewId: view.id } as const;
  const readerState: MobileReaderLocationState = { backTo: mobileViewPath(view.id) };
  const editState: MobileViewEditLocationState = { fromViewPage: true };

  const menuItems: ActionSheetItem[] = [
    ...(editable
      ? [
          {
            id: 'edit-view',
            label: localize('view.editTitle'),
            icon: <Pencil size={17} strokeWidth={1.7} />,
            'data-testid': 'mobile-view-edit-option',
            onSelect: () => void navigate(mobileViewEditPath(view.id), { state: editState }),
          } satisfies ActionSheetItem,
        ]
      : []),
    {
      id: 'delete-view',
      label: localize('view.delete'),
      icon: <Trash2 size={17} strokeWidth={1.7} />,
      danger: true,
      'data-testid': 'mobile-view-delete-option',
      onSelect: () => setConfirmDelete(true),
    },
  ];

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    const deleted = await browsingService.deleteView(view.id);
    if (deleted) {
      const index: unknown = window.history.state?.idx;
      if (typeof index === 'number' && index > 0) void navigate(-1);
      else void navigate(MOBILE_LIBRARY_PATH, { replace: true });
    } else {
      setDeleting(false);
    }
  };

  const hasEmpty = webpageState.phase !== 'loading' && webpages.length === 0;

  return (
    <main
      ref={scrollRestorationService.bindScrollContainer}
      className={hasEmpty ? 'm-page has-empty' : 'm-page'}
      data-testid="mobile-view-page"
    >
      <MobileTopBar
        backTo={MOBILE_LIBRARY_PATH}
        title={title}
        trailing={
          <MobileSortControl
            value={sort}
            hideSort={!editable}
            extraItems={menuItems}
            onChange={(change) => void browsingService.setSort(scope, change)}
          />
        }
      />

      {description ? <p className="m-page-desc m-view-page-desc">{description}</p> : null}

      {webpageState.phase === 'loading' ? (
        <MobileSkeleton rows={5} />
      ) : webpages.length === 0 ? (
        <MobileEmptyState
          title={localize(EMPTY_TITLES[status])}
          action={
            editable ? (
              <Link
                to={mobileViewEditPath(view.id)}
                state={editState}
                className={status === 'ok' ? 'm-button' : 'm-button is-primary'}
                data-testid="mobile-view-empty-edit"
              >
                {localize(status === 'ok' ? 'view.editRuleShort' : 'view.editRule')}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <section className="m-section m-section-list m-section-articles">
          <ul className="m-list m-article-list" data-testid="mobile-webpage-list">
            {webpages.map((webpage) => (
              <MobileWebpageRow
                key={webpage.id}
                webpage={webpage}
                dateFormatter={dateFormatter}
                readerState={readerState}
              />
            ))}
          </ul>
        </section>
      )}

      <MobileConfirmSheet
        open={confirmDelete}
        title={localize('view.deleteTitle')}
        description={localize('view.deleteDescription', { name: title })}
        confirmLabel={localize('view.delete')}
        danger
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onClose={() => {
          if (!deleting) setConfirmDelete(false);
        }}
      />
    </main>
  );
}
