import { SMART_VIEW_SCHEMA_VERSION } from '@hamsterbase/domain';
import '../../styles/smartViewNav.css';
import { SidebarGroup, type SidebarItem } from '@hamsterbase-modules/ui';
import { CircleAlert, Layers2, Plus } from 'lucide-react';
import { createPath, useLocation, useNavigate } from 'react-router';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { localize } from '@/base/locales/nls';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { cx } from '@/base/styles/cx';
import { errorMessage } from '@hamsterbase/base';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { IWebpageBrowsingService } from '@/library/services/webpage-browsing/webpageBrowsingService';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { desktopWebpageListPath } from '@/library/services/desktop-routes/desktopRoutes';
import { OPEN_SMART_VIEW_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { useMenuItems } from '@/library/view/shared/hooks/useMenu';
import { useService } from '@/base/react/useService';
import { menuStyles } from '@/library/view/shared/styles/menuStyles';
import { sidebarStyles } from '../../styles/sidebarStyles';

export function SmartViewNavigation() {
  const service = useService(ISmartViewService),
    browsing = useService(IWebpageBrowsingService),
    commands = useService(ICommandService);
  useWatchEvent(service.onDidChange);
  useWatchEvent(browsing.onDidChange);
  const menuItems = useMenuItems(desktopMenus.smartView);
  const navigate = useNavigate();
  const location = useLocation();
  const { views, error, ready } = service.getState();
  const items = views.map((view): SidebarItem => {
    const label = view.name.trim() || localize('view.untitled');
    const active = browsing.state.activeView?.id === view.id;
    const href = desktopWebpageListPath({ kind: 'view', viewId: view.id });
    const matches = browsing.state.viewMatches.get(view.id);
    return {
      id: view.id,
      label,
      active,
      href,
      title: view.description.trim() || label,
      icon: <Layers2 size={14} strokeWidth={1.5} className="shrink-0" />,
      draggable: view.schemaVersion <= SMART_VIEW_SCHEMA_VERSION,
      className: cx(
        'hb-smart-nav',
        sidebarStyles.NavItem,
        active ? sidebarStyles.NavItemActive : sidebarStyles.NavItemRest,
      ),
      onClick: (event) => {
        // 保留修饰键打开新标签页等原生链接行为。
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.altKey ||
          event.ctrlKey ||
          event.shiftKey
        )
          return;
        event.preventDefault();
        void navigate(href, { replace: createPath(location) === href });
      },
      trailing: (
        <span className={cx('hb-view-count', sidebarStyles.NavCount)}>
          {matches?.status === 'ok' ? (
            matches.items.length
          ) : (
            <CircleAlert
              size={13}
              strokeWidth={1.5}
              className={matches?.status === 'invalid-rule' ? 'text-danger' : undefined}
              aria-label={localize(
                matches?.status === 'unsupported-version' ? 'view.upgrade' : 'view.invalid',
              )}
            />
          )}
        </span>
      ),
      menu: {
        label: localize('view.actions', { name: label }),
        items: menuItems(view),
        className: menuStyles.Library,
      },
    };
  });
  const reorder = (id: string, toIndex: number) => {
    void service.moveView(id, toIndex).catch((cause) =>
      commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        variant: 'error',
        message: errorMessage(cause),
      }),
    );
  };
  return (
    <SidebarGroup
      className="hb-smart-view-group mt-5"
      title={localize('view.views')}
      titleAction={{
        icon: <Plus aria-hidden strokeWidth={1.5} />,
        label: localize('view.createTitle'),
        onClick: () => void commands.executeCommand(OPEN_SMART_VIEW_COMMAND_ID),
      }}
      items={items}
      sortable
      onReorder={reorder}
    >
      {views.length === 0 && (
        <p className="m-0 px-2 py-1 text-[12px] text-faint">
          {error || localize(ready ? 'view.none' : 'common.loading')}
        </p>
      )}
    </SidebarGroup>
  );
}
