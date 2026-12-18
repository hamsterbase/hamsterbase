import { useMemo } from 'react';
import {
  Button,
  EmptyState,
  Segmented,
  Spinner,
  type SegmentedItem,
} from '@hamsterbase-modules/ui';
import {
  Copy,
  Download,
  Eye,
  FileImage,
  FileText,
  FolderArchive,
  Globe,
  MessageSquareWarning,
  Printer,
  Sparkles,
} from 'lucide-react';
import type { ConversionResult } from '../converter/parseSnapshotInput';
import { buildReaderDocumentHtml, type PaperTheme } from '../converter/readerDocumentHtml';
import { formatMessage, type SupportedLocale } from '../i18n/messages';

export type OutputViewMode = 'reader' | 'original' | 'markdown';

interface OutputStageProps {
  readonly locale: SupportedLocale;
  readonly viewMode: OutputViewMode;
  readonly rawHtml: string;
  readonly markdown: string;
  readonly result: ConversionResult | null;
  readonly parsing: boolean;
  readonly exportingZip: boolean;
  readonly exportingPng: boolean;
  readonly exportingPdf: boolean;
  readonly paperTheme: PaperTheme;
  readonly exportWidthPx: number;
  readonly includeCredit: boolean;
  readonly onViewModeChange: (mode: OutputViewMode) => void;
  readonly onCopyMarkdown: () => void;
  readonly onDownloadMarkdown: () => void;
  readonly onExportZip: () => void;
  readonly onExportPng: () => void;
  readonly onExportPdf: () => void;
  readonly onLoadDefaultSample: () => void;
  readonly onReportIssue?: () => void;
}

export function OutputStage({
  locale,
  viewMode,
  rawHtml,
  markdown,
  result,
  parsing,
  exportingZip,
  exportingPng,
  exportingPdf,
  paperTheme,
  exportWidthPx,
  includeCredit,
  onViewModeChange,
  onCopyMarkdown,
  onDownloadMarkdown,
  onExportZip,
  onExportPng,
  onExportPdf,
  onLoadDefaultSample,
  onReportIssue,
}: OutputStageProps) {
  const t = (key: Parameters<typeof formatMessage>[1], params?: Record<string, string | number>) =>
    formatMessage(locale, key, params);

  const viewItems: readonly SegmentedItem<OutputViewMode>[] = [
    { value: 'reader', label: t('toolbar.view.reader'), icon: <Eye size={13} /> },
    { value: 'original', label: t('toolbar.view.original'), icon: <Globe size={13} /> },
    { value: 'markdown', label: t('toolbar.view.markdown'), icon: <FileText size={13} /> },
  ];

  const previewHtml = useMemo(() => {
    if (!result) return '';
    return buildReaderDocumentHtml({
      bodyHtml: result.bodyHtml,
      lang: result.lang,
      paperTheme,
      maxWidthPx: Math.max(480, exportWidthPx - 64),
      creditText: includeCredit ? formatMessage(locale, 'watermark.credit') : undefined,
    });
  }, [exportWidthPx, includeCredit, locale, paperTheme, result]);

  return (
    <main className="hast-stage">
      <div className="hast-stage-bar">
        <div className="hast-stage-meta">
          <Segmented
            className="hast-view-segmented"
            items={viewItems}
            value={viewMode}
            onChange={onViewModeChange}
          />
          {onReportIssue && (
            <Button
              variant="ghost"
              size="md"
              icon={<MessageSquareWarning size={13} />}
              onClick={onReportIssue}
            >
              {t('report.entry')}
            </Button>
          )}
        </div>

        <div className="hast-export-actions">
          <Button
            variant="secondary"
            size="md"
            icon={<Copy size={13} />}
            disabled={!result}
            onClick={onCopyMarkdown}
          >
            {t('toolbar.copyMarkdown')}
          </Button>
          <Button
            variant="secondary"
            size="md"
            icon={<Download size={13} />}
            disabled={!result}
            onClick={onDownloadMarkdown}
          >
            {t('toolbar.downloadMarkdown')}
          </Button>
          <Button
            variant="secondary"
            size="md"
            icon={<FolderArchive size={13} />}
            title={t('toolbar.downloadZipTooltip')}
            loading={exportingZip}
            disabled={!result}
            onClick={onExportZip}
          >
            {t('toolbar.downloadZip')}
          </Button>
          <Button
            variant="secondary"
            size="md"
            icon={<FileImage size={13} />}
            loading={exportingPng}
            disabled={!result}
            onClick={onExportPng}
          >
            {t('toolbar.exportImage')}
          </Button>
          <Button
            variant="primary"
            size="md"
            icon={<Printer size={13} />}
            loading={exportingPdf}
            disabled={!result}
            onClick={onExportPdf}
          >
            {t('toolbar.exportPdf')}
          </Button>
        </div>
      </div>

      <div className="hast-stage-body">
        {parsing && !result ? (
          <div
            style={{
              margin: 'auto',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
              color: 'var(--hb-muted)',
            }}
          >
            <Spinner size="md" />
            <span>{t('status.parsing')}</span>
          </div>
        ) : !result ? (
          <div style={{ margin: 'auto', maxWidth: 460 }}>
            <EmptyState
              media={<Sparkles size={28} style={{ color: 'var(--hb-accent)' }} />}
              title={t('empty.title')}
              description={t('empty.description')}
              action={
                <Button variant="primary" size="md" onClick={onLoadDefaultSample}>
                  {t('empty.action')}
                </Button>
              }
            />
          </div>
        ) : viewMode === 'reader' ? (
          <div className="hast-preview-frame-shell" style={{ maxWidth: exportWidthPx }}>
            <iframe
              className="hast-preview-iframe"
              title={result.title}
              sandbox="allow-same-origin"
              srcDoc={previewHtml}
            />
          </div>
        ) : viewMode === 'original' ? (
          <div className="hast-preview-frame-shell hast-original-frame-shell">
            <iframe
              className="hast-preview-iframe"
              title={result.title}
              sandbox=""
              srcDoc={rawHtml}
            />
          </div>
        ) : (
          <div className="hast-code-panel">
            <pre className="hast-code-pre">{markdown}</pre>
          </div>
        )}
      </div>
    </main>
  );
}
