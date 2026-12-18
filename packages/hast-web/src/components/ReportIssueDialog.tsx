import { Button, Dialog } from '@hamsterbase-modules/ui';
import { ExternalLink, TriangleAlert } from 'lucide-react';
import { trackEvent } from '../analytics';
import type { SnapshotFormat } from '@hamsterbase-modules/snapshot-parser';
import type { ConversionEngine } from '../converter/parseSnapshotInput';
import { formatMessage, type MessageKey, type SupportedLocale } from '../i18n/messages';

const ISSUE_NEW_URL = 'https://github.com/hamsterbase/hamsterbase/issues/new';

const FORMAT_LABELS: Record<SnapshotFormat, string> = {
  html: 'HTML',
  mhtml: 'MHTML',
  webarchive: 'WebArchive',
};

export interface IssueReportDraft {
  readonly sourceUrl?: string;
  readonly format?: SnapshotFormat;
  readonly engine?: ConversionEngine;
  readonly errorCode?: string;
}

function resolveHost(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).host || undefined;
  } catch {
    return undefined;
  }
}

function buildIssueUrl(locale: SupportedLocale, draft: IssueReportDraft): string {
  const t = (key: MessageKey, params?: Record<string, string | number>) =>
    formatMessage(locale, key, params);
  const engine = draft.errorCode
    ? t('report.engine.failed', { code: draft.errorCode })
    : draft.engine === 'hast'
      ? t('report.engine.hast')
      : t('report.engine.readability');
  const title = t('report.issueTitle', {
    host: resolveHost(draft.sourceUrl) ?? t('report.unknownHost'),
  });
  const body = t('report.issueBody', {
    url: draft.sourceUrl || t('report.urlMissing'),
    format: draft.format ? FORMAT_LABELS[draft.format] : '—',
    engine,
    browser: navigator.userAgent,
  });
  return `${ISSUE_NEW_URL}?${new URLSearchParams({ title, body }).toString()}`;
}

interface ReportIssueDialogProps {
  readonly locale: SupportedLocale;
  readonly draft: IssueReportDraft;
  readonly onClose: () => void;
}

export function ReportIssueDialog({ locale, draft, onClose }: ReportIssueDialogProps) {
  const t = (key: MessageKey) => formatMessage(locale, key);

  const handleSubmit = () => {
    trackEvent('submit-report');
    window.open(buildIssueUrl(locale, draft), '_blank', 'noopener,noreferrer');
    onClose();
  };

  return (
    <Dialog
      title={t('report.title')}
      description={t('report.description')}
      onClose={onClose}
      closeLabel={t('common.close')}
      width={520}
      footer={
        <>
          <Button variant="secondary" size="md" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="md"
            icon={<ExternalLink size={13} />}
            onClick={handleSubmit}
          >
            {t('report.submit')}
          </Button>
        </>
      }
    >
      <ol className="hast-report-steps">
        <li>{t('report.step1')}</li>
        <li>{t('report.step2')}</li>
        <li>{t('report.step3')}</li>
      </ol>
      <div className="hast-report-warning" role="note">
        <TriangleAlert size={14} aria-hidden="true" />
        <p>{t('report.publicWarning')}</p>
      </div>
    </Dialog>
  );
}
