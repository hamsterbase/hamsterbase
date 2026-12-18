import { Button, IconButton, SettingsGroup, type SettingsItem } from '@hamsterbase-modules/ui';
import { ArrowUpRight, Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { inboxServerDocsUrl } from '@/core/inboxServer';
import { useDesktopToast } from '@/library/view/overlays/DesktopToast/useDesktopToast';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { IInboxServerService } from '@/apps/electron-renderer/services/inbox-server/inboxServerService';
import { inboxServerStyles as styles } from './styles/inboxServerStyles';

export function InboxServerSettings() {
  const analytics = useService(IAnalyticsService);
  const inboxServer = useService(IInboxServerService);
  const clipboard = useService(IClipboardService);
  const toast = useDesktopToast();
  useWatchEvent(inboxServer.onDidChange);

  const [toggling, setToggling] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [showToken, setShowToken] = useState(false);

  const state = inboxServer.state;

  const copyText = async (
    value: string,
    successKey: 'inboxServer.endpointCopied' | 'inboxServer.tokenCopied',
  ) => {
    try {
      await clipboard.writeText(value);
      toast({ message: localize(successKey), variant: 'success' });
    } catch (cause) {
      toast({ message: errorMessage(cause), variant: 'error' });
    }
  };

  const toggleEnabled = async (enabled: boolean) => {
    if (toggling) return;
    setToggling(true);
    try {
      const next = await inboxServer.setEnabled(enabled);
      if (enabled && next.status === 'error' && next.error) {
        toast({ message: next.error, variant: 'error' });
      } else if (next.enabled === enabled) {
        analytics.track(ANALYTICS_EVENTS.INBOX_SERVER_TOGGLED, { enabled });
      }
    } catch (cause) {
      toast({ message: errorMessage(cause), variant: 'error' });
    } finally {
      setToggling(false);
    }
  };

  const regenerateToken = async () => {
    if (regenerating) return;
    setRegenerating(true);
    try {
      await inboxServer.regenerateToken();
      toast({ message: localize('inboxServer.tokenRegenerated'), variant: 'success' });
    } catch (cause) {
      toast({ message: errorMessage(cause), variant: 'error' });
    } finally {
      setRegenerating(false);
    }
  };

  const items: SettingsItem[] = [
    {
      id: 'inbox-server-enabled',
      type: 'switch',
      title: localize('inboxServer.enable'),
      description:
        state.enabled && state.status === 'running'
          ? localize('inboxServer.runningLocally')
          : localize('inboxServer.enableDescription'),
      checked: state.enabled,
      disabled: toggling,
      onChange: (enabled) => void toggleEnabled(enabled),
    },
  ];

  if (state.status === 'error' && state.error) {
    items.push({
      id: 'inbox-server-error',
      type: 'custom',
      title: localize('inboxServer.status'),
      description: (
        <p className={styles.ErrorText} role="alert">
          {state.error}
        </p>
      ),
      control: (
        <Button
          size="sm"
          variant="secondary"
          loading={toggling}
          onClick={() => void toggleEnabled(state.enabled)}
        >
          {localize('common.retry')}
        </Button>
      ),
    });
  }

  if (state.enabled) {
    items.push(
      {
        id: 'inbox-server-endpoint',
        type: 'custom',
        title: localize('inboxServer.endpoint'),
        control: (
          <div className={styles.Row}>
            <span className={styles.Value} data-testid="inbox-server-endpoint">
              {state.endpoint}
            </span>
            <IconButton
              size="sm"
              variant="ghost"
              aria-label={localize('inboxServer.endpointCopy')}
              title={localize('inboxServer.endpointCopy')}
              onClick={() => void copyText(state.endpoint, 'inboxServer.endpointCopied')}
            >
              <Copy size={14} strokeWidth={1.5} />
            </IconButton>
          </div>
        ),
      },
      {
        id: 'inbox-server-token',
        type: 'custom',
        title: localize('inboxServer.token'),
        control: (
          <div className={styles.Row}>
            <span className={styles.Value} data-testid="inbox-server-token">
              {showToken ? state.token : '••••••••••••'}
            </span>
            <IconButton
              size="sm"
              variant="ghost"
              aria-label={localize(showToken ? 'common.hide' : 'common.show')}
              title={localize(showToken ? 'common.hide' : 'common.show')}
              onClick={() => setShowToken((value) => !value)}
            >
              {showToken ? (
                <EyeOff size={14} strokeWidth={1.5} />
              ) : (
                <Eye size={14} strokeWidth={1.5} />
              )}
            </IconButton>
            <IconButton
              size="sm"
              variant="ghost"
              aria-label={localize('inboxServer.tokenCopy')}
              title={localize('inboxServer.tokenCopy')}
              onClick={() => void copyText(state.token, 'inboxServer.tokenCopied')}
            >
              <Copy size={14} strokeWidth={1.5} />
            </IconButton>
            <IconButton
              size="sm"
              variant="ghost"
              disabled={regenerating}
              aria-label={localize('inboxServer.tokenRegenerate')}
              title={localize('inboxServer.tokenRegenerate')}
              onClick={() => void regenerateToken()}
            >
              <RefreshCw size={14} strokeWidth={1.5} />
            </IconButton>
          </div>
        ),
      },
      {
        id: 'inbox-server-docs',
        type: 'custom',
        title: localize('inboxServer.docs'),
        control: (
          <a
            data-external-link
            className={settingsStyles.ExternalLink}
            href={inboxServerDocsUrl(getCurrentLocale())}
            target="_blank"
            rel="noopener noreferrer"
          >
            {localize('inboxServer.docsAction')}
            <ArrowUpRight aria-hidden size={13} strokeWidth={1.8} />
          </a>
        ),
      },
    );
  }

  return <SettingsGroup title={localize('inboxServer.title')} items={items} />;
}
