import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Button, Divider, Select, Switch, type SelectOption } from '@hamsterbase-modules/ui';
import { Lock, Sparkles, Upload } from 'lucide-react';
import type { PaperTheme } from '../converter/readerDocumentHtml';
import { SAMPLE_SNAPSHOTS, type SampleSnapshot, type SampleSnapshotId } from '../converter/samples';
import { formatMessage, type SupportedLocale } from '../i18n/messages';

interface InputPanelProps {
  readonly locale: SupportedLocale;
  readonly activeSampleId: SampleSnapshotId | null;
  readonly fileName?: string;
  readonly paperTheme: PaperTheme;
  readonly exportWidthPx: number;
  readonly includeCredit: boolean;
  readonly includeFrontmatter: boolean;
  readonly errorMessage: string | null;
  readonly onReportError?: () => void;
  readonly onSelectFile: (file: File) => void;
  readonly onSelectSample: (sample: SampleSnapshot) => void;
  readonly onPaperThemeChange: (theme: PaperTheme) => void;
  readonly onExportWidthChange: (width: number) => void;
  readonly onIncludeCreditChange: (checked: boolean) => void;
  readonly onIncludeFrontmatterChange: (checked: boolean) => void;
}

export function InputPanel({
  locale,
  activeSampleId,
  fileName,
  paperTheme,
  exportWidthPx,
  includeCredit,
  includeFrontmatter,
  errorMessage,
  onReportError,
  onSelectFile,
  onSelectSample,
  onPaperThemeChange,
  onExportWidthChange,
  onIncludeCreditChange,
  onIncludeFrontmatterChange,
}: InputPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const t = (key: Parameters<typeof formatMessage>[1], params?: Record<string, string | number>) =>
    formatMessage(locale, key, params);

  const paperOptions: SelectOption[] = [
    { value: 'paper', label: t('input.paper.paper') },
    { value: 'quiet', label: t('input.paper.quiet') },
    { value: 'sepia', label: t('input.paper.sepia') },
    { value: 'green', label: t('input.paper.green') },
    { value: 'night', label: t('input.paper.night') },
  ];

  const widthOptions: SelectOption[] = [
    { value: '680', label: '680 px' },
    { value: '800', label: '800 px' },
    { value: '960', label: '960 px' },
  ];

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) onSelectFile(file);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) onSelectFile(file);
  };

  return (
    <aside className="hast-sidebar">
      <section className="hast-section">
        <h2 className="hast-section-title">{t('input.title')}</h2>
        {errorMessage && (
          <div className="hast-error-banner" role="alert">
            {errorMessage}
            {onReportError && (
              <>
                {' '}
                <button type="button" className="hast-error-action" onClick={onReportError}>
                  {t('report.errorLink')}
                </button>
              </>
            )}
          </div>
        )}
        <div
          className="hast-dropzone"
          data-dragging={dragging ? 'true' : 'false'}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <Upload size={20} style={{ color: 'var(--hb-accent)' }} aria-hidden="true" />
          <p className="hast-dropzone-title">{t('input.dropTitle')}</p>
          <p className="hast-dropzone-hint">{t('input.dropHint')}</p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".html,.htm,.mhtml,.mht,.webarchive"
            onChange={handleFileChange}
            hidden
          />
          <Button variant="primary" size="md" onClick={() => fileInputRef.current?.click()}>
            {t('input.chooseFile')}
          </Button>
          <p className="hast-privacy-note">
            <Lock size={11} aria-hidden="true" />
            {t('input.privacyNote')}
          </p>
          {fileName && (
            <span className="hast-meta-item" title={fileName}>
              {t('status.fileLoaded', { name: fileName })}
            </span>
          )}
        </div>
      </section>

      <section className="hast-section">
        <h2 className="hast-section-title">{t('input.samplesTitle')}</h2>
        <div className="hast-sample-list">
          {SAMPLE_SNAPSHOTS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              className="hast-sample-card"
              data-active={activeSampleId === sample.id ? 'true' : 'false'}
              onClick={() => onSelectSample(sample)}
            >
              <span className="hast-sample-name">
                <Sparkles
                  size={12}
                  style={{ display: 'inline', marginRight: 5, verticalAlign: '-1px' }}
                  aria-hidden="true"
                />
                {t(sample.titleKey)}
              </span>
              <span className="hast-sample-desc">{t(sample.descriptionKey)}</span>
            </button>
          ))}
        </div>
      </section>

      <Divider />

      <section className="hast-section">
        <h2 className="hast-section-title">{t('input.exportOptions')}</h2>
        <div className="hast-field">
          <span className="hast-field-label">{t('input.paperTheme')}</span>
          <Select
            style={{ width: '100%' }}
            options={paperOptions}
            value={paperTheme}
            onValueChange={(value) => onPaperThemeChange(value as PaperTheme)}
            size="small"
          />
        </div>
        <div className="hast-field">
          <span className="hast-field-label">{t('input.exportWidth')}</span>
          <Select
            style={{ width: '100%' }}
            options={widthOptions}
            value={String(exportWidthPx)}
            onValueChange={(value) => onExportWidthChange(Number(value))}
            size="small"
          />
        </div>
        <label className="hast-switch-row">
          <span className="hast-field-label">{t('input.frontmatter')}</span>
          <Switch checked={includeFrontmatter} onChange={onIncludeFrontmatterChange} />
        </label>
        <label className="hast-switch-row">
          <span className="hast-field-label">{t('input.watermark')}</span>
          <Switch checked={includeCredit} onChange={onIncludeCreditChange} />
        </label>
      </section>
    </aside>
  );
}
