import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconButton, Select, ToastStore, Toaster } from '@hamsterbase-modules/ui';
import { Moon, ShieldCheck, Sun } from 'lucide-react';
import { trackEvent } from './analytics';
import logoUrl from './assets/hamsterbase-logo.png';
import { CornerCta } from './components/CornerCta';
import { InfoSections } from './components/InfoSections';
import { InputPanel } from './components/InputPanel';
import { OutputStage, type OutputViewMode } from './components/OutputStage';
import { ReportIssueDialog, type IssueReportDraft } from './components/ReportIssueDialog';
import { formatMarkdownWithFrontmatter } from './converter/astToMarkdown';
import {
  downloadMarkdownFile,
  exportMarkdownZip,
  exportReaderPdf,
  exportReaderPng,
} from './converter/exportFiles';
import {
  convertHtmlSnapshot,
  detectSnapshotFormat,
  readSnapshotFile,
  type ConversionResult,
  type SnapshotInputData,
} from './converter/parseSnapshotInput';
import type { PaperTheme } from './converter/readerDocumentHtml';
import {
  SAMPLE_SNAPSHOTS,
  loadSampleSnapshot,
  type SampleSnapshot,
  type SampleSnapshotId,
} from './converter/samples';
import {
  LOCALE_OPTIONS,
  LOCALE_SEO,
  detectInitialLocale,
  formatMessage,
  pathForLocale,
  urlForLocale,
  type SupportedLocale,
} from './i18n/messages';

type UiTheme = 'light' | 'dark';

interface ConversionError {
  readonly message: string;
  readonly report?: IssueReportDraft;
}

const THEME_STORAGE_KEY = 'hast-web-theme';

function detectInitialTheme(): UiTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // 忽略存储受限错误。
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function App() {
  const toastStore = useMemo(() => new ToastStore({ max: 3 }), []);
  const [locale, setLocale] = useState<SupportedLocale>(() => detectInitialLocale());
  const [uiTheme, setUiTheme] = useState<UiTheme>(() => detectInitialTheme());
  const [paperTheme, setPaperTheme] = useState<PaperTheme>(() =>
    detectInitialTheme() === 'dark' ? 'night' : 'paper',
  );
  const [exportWidthPx, setExportWidthPx] = useState(800);
  const [includeCredit, setIncludeCredit] = useState(true);
  const [includeFrontmatter, setIncludeFrontmatter] = useState(false);
  const [viewMode, setViewMode] = useState<OutputViewMode>('reader');

  const [activeSampleId, setActiveSampleId] = useState<SampleSnapshotId | null>('x-thread');
  const [currentInput, setCurrentInput] = useState<SnapshotInputData | null>(null);
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [parsing, setParsing] = useState(true);
  const [exportingZip, setExportingZip] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [conversionError, setConversionError] = useState<ConversionError | null>(null);
  const [reportDraft, setReportDraft] = useState<IssueReportDraft | null>(null);
  const runIdRef = useRef(0);

  const t = useCallback(
    (key: Parameters<typeof formatMessage>[1], params?: Record<string, string | number>) =>
      formatMessage(locale, key, params),
    [locale],
  );

  useEffect(() => {
    const title = formatMessage(locale, 'meta.title');
    const description = formatMessage(locale, 'meta.description');
    const seo = LOCALE_SEO[locale];
    const canonicalUrl = urlForLocale(locale);
    document.documentElement.lang = seo.htmlLang;
    document.title = title;
    const setMeta = (selector: string, content: string) => {
      document.querySelector(selector)?.setAttribute('content', content);
    };
    setMeta('meta[name="description"]', description);
    setMeta('meta[property="og:url"]', canonicalUrl);
    setMeta('meta[property="og:locale"]', seo.ogLocale);
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', description);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonicalUrl);
  }, [locale]);

  useEffect(() => {
    const handlePopState = () => setLocale(detectInitialLocale());
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = uiTheme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, uiTheme);
    } catch {
      // 忽略存储受限错误。
    }
  }, [uiTheme]);

  const runConversion = useCallback(
    async (input: SnapshotInputData, targetLocale: SupportedLocale) => {
      const runId = ++runIdRef.current;
      setParsing(true);
      setConversionError(null);
      try {
        const converted = await convertHtmlSnapshot(input, targetLocale);
        if (runId !== runIdRef.current) return;
        setResult(converted);
      } catch (error) {
        if (runId !== runIdRef.current) return;
        const code = error instanceof Error ? error.message : String(error);
        const message =
          code === 'EMPTY_CONTENT'
            ? formatMessage(targetLocale, 'error.emptyContent')
            : formatMessage(targetLocale, 'error.parseFailed', { reason: code });
        setConversionError({
          message,
          report: {
            sourceUrl: input.sourceUrl,
            format: detectSnapshotFormat(input.fileName ?? ''),
            errorCode: code,
          },
        });
        setResult(null);
      } finally {
        if (runId === runIdRef.current) setParsing(false);
      }
    },
    [],
  );

  const handleSelectSample = useCallback(
    async (sample: SampleSnapshot) => {
      const runId = ++runIdRef.current;
      setActiveSampleId(sample.id);
      setParsing(true);
      setConversionError(null);
      try {
        const data = await loadSampleSnapshot(sample);
        if (runId !== runIdRef.current) return;
        // 每次重新选择示例都传入新对象引用，避免点击当前已选中示例时 effect 不触发导致停留在解析态。
        setCurrentInput({ ...data });
      } catch (error) {
        if (runId !== runIdRef.current) return;
        setParsing(false);
        setResult(null);
        setConversionError({
          message: formatMessage(locale, 'error.parseFailed', {
            reason: error instanceof Error ? error.message : String(error),
          }),
        });
      }
    },
    [locale],
  );

  const initialSampleLoadedRef = useRef(false);
  useEffect(() => {
    if (initialSampleLoadedRef.current) return;
    initialSampleLoadedRef.current = true;
    void handleSelectSample(SAMPLE_SNAPSHOTS[0]!);
  }, [handleSelectSample]);

  useEffect(() => {
    if (!currentInput) return;
    void runConversion(currentInput, locale);
  }, [currentInput, locale, runConversion]);

  const handleLocaleChange = (next: string) => {
    const nextLocale = next as SupportedLocale;
    trackEvent('change-locale', { locale: nextLocale });
    setLocale(nextLocale);
    const nextPath = pathForLocale(nextLocale);
    if (window.location.pathname !== nextPath || window.location.search) {
      window.history.pushState(null, '', nextPath);
    }
  };

  const handleUserSelectSample = (sample: SampleSnapshot) => {
    trackEvent('select-sample', { sample: sample.id });
    void handleSelectSample(sample);
  };

  const handleViewModeChange = (mode: OutputViewMode) => {
    trackEvent('switch-view', { view: mode });
    setViewMode(mode);
  };

  const handleSelectFile = useCallback(
    async (file: File) => {
      trackEvent('open-file', { format: detectSnapshotFormat(file.name) ?? 'unsupported' });
      setConversionError(null);
      try {
        const input = await readSnapshotFile(file);
        setActiveSampleId(null);
        setCurrentInput(input);
      } catch (error) {
        const code = error instanceof Error ? error.message : String(error);
        if (code === 'UNSUPPORTED_FILE') {
          setConversionError({ message: t('error.unsupportedFile') });
          return;
        }
        setConversionError({
          message: t('error.parseFailed', { reason: code }),
          report: { format: detectSnapshotFormat(file.name), errorCode: code },
        });
      }
    },
    [t],
  );

  const formattedMarkdown = useMemo(() => {
    if (!result) return '';
    return formatMarkdownWithFrontmatter(
      result.markdown,
      {
        title: result.title,
        author: result.author,
        publishedAt: result.publishedAt,
        sourceUrl: result.sourceUrl,
        tags: result.tags,
      },
      includeFrontmatter,
    );
  }, [includeFrontmatter, result]);

  const handleCopyMarkdown = async () => {
    if (!result) return;
    trackEvent('copy-markdown', { frontmatter: includeFrontmatter });
    await navigator.clipboard.writeText(formattedMarkdown);
    toastStore.show({ message: t('toast.copied'), variant: 'success' });
  };

  const handleDownloadMarkdown = () => {
    if (!result) return;
    trackEvent('download-markdown', { frontmatter: includeFrontmatter });
    downloadMarkdownFile(formattedMarkdown, result.title);
    toastStore.show({ message: t('toast.markdownDownloaded'), variant: 'success' });
  };

  const handleExportZip = async () => {
    if (!result || exportingZip) return;
    setExportingZip(true);
    try {
      const exported = await exportMarkdownZip({ result, includeFrontmatter });
      trackEvent('download-zip', {
        frontmatter: includeFrontmatter,
        images: exported.imageCount,
      });
      const message =
        exported.imageCount === 0
          ? t('toast.zipDownloadedNoImages')
          : exported.imageCount === 1
            ? t('toast.zipDownloadedOne')
            : t('toast.zipDownloaded', { count: exported.imageCount });
      toastStore.show({ message, variant: 'success' });
    } catch (error) {
      toastStore.show({
        message: t('error.zipExportFailed', {
          reason: error instanceof Error ? error.message : String(error),
        }),
        variant: 'error',
      });
    } finally {
      setExportingZip(false);
    }
  };

  const handleExportPng = async () => {
    if (!result || exportingPng) return;
    trackEvent('export-png', { paper: paperTheme, width: exportWidthPx, credit: includeCredit });
    setExportingPng(true);
    try {
      const exported = await exportReaderPng({
        bodyHtml: result.bodyHtml,
        title: result.title,
        lang: result.lang,
        paperTheme,
        widthPx: exportWidthPx,
        creditText: includeCredit ? t('watermark.credit') : undefined,
      });
      toastStore.show({
        message: exported.clamped ? t('toast.imageClamped') : t('toast.imageExported'),
        variant: 'success',
      });
    } catch (error) {
      toastStore.show({
        message: t('error.imageExportFailed', {
          reason: error instanceof Error ? error.message : String(error),
        }),
        variant: 'error',
      });
    } finally {
      setExportingPng(false);
    }
  };

  const handleExportPdf = async () => {
    if (!result || exportingPdf) return;
    trackEvent('export-pdf', { paper: paperTheme, width: exportWidthPx, credit: includeCredit });
    setExportingPdf(true);
    try {
      await exportReaderPdf({
        bodyHtml: result.bodyHtml,
        lang: result.lang,
        paperTheme,
        maxWidthPx: Math.max(480, exportWidthPx - 64),
        creditText: includeCredit ? t('watermark.credit') : undefined,
      });
      toastStore.show({ message: t('toast.pdfReady'), variant: 'info' });
    } catch {
      toastStore.show({ message: t('error.pdfExportFailed'), variant: 'error' });
    } finally {
      setExportingPdf(false);
    }
  };

  const errorReport = conversionError?.report;
  const handleReportError = errorReport
    ? () => {
        trackEvent('open-report', { from: 'error' });
        setReportDraft(errorReport);
      }
    : undefined;
  const handleReportResult =
    result && activeSampleId === null
      ? () => {
          trackEvent('open-report', { from: 'toolbar' });
          setReportDraft({
            sourceUrl: result.sourceUrl,
            format: detectSnapshotFormat(currentInput?.fileName ?? ''),
            engine: result.engine,
          });
        }
      : undefined;

  const toggleUiTheme = () => {
    const next: UiTheme = uiTheme === 'dark' ? 'light' : 'dark';
    trackEvent('toggle-theme', { theme: next });
    setUiTheme(next);
    if (next === 'dark' && paperTheme === 'paper') setPaperTheme('night');
    if (next === 'light' && paperTheme === 'night') setPaperTheme('paper');
  };

  return (
    <div
      className="hast-shell"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files?.[0];
        if (file) void handleSelectFile(file);
      }}
    >
      <header className="hast-header">
        <div className="hast-brand">
          <a
            className="hast-brand-logo"
            href={t('cta.link')}
            target="_blank"
            rel="noopener noreferrer"
            title="HamsterBase"
            aria-label="HamsterBase"
            onClick={() => trackEvent('click-link', { target: 'logo' })}
          >
            <img src={logoUrl} alt="" width={32} height={32} />
          </a>
          <div>
            <h1 className="hast-brand-title">{t('brand.name')}</h1>
            <div className="hast-brand-sub">{t('brand.tagline')}</div>
          </div>
          <a className="hast-local-pill" href="#faq">
            <ShieldCheck size={12} aria-hidden="true" />
            {t('brand.localBadge')}
          </a>
        </div>

        <div className="hast-header-actions">
          <Select
            aria-label={t('toolbar.language')}
            options={LOCALE_OPTIONS}
            value={locale}
            onValueChange={handleLocaleChange}
            size="small"
          />

          <IconButton
            aria-label={uiTheme === 'dark' ? t('toolbar.themeLight') : t('toolbar.themeDark')}
            title={uiTheme === 'dark' ? t('toolbar.themeLight') : t('toolbar.themeDark')}
            size="md"
            variant="ghost"
            onClick={toggleUiTheme}
          >
            {uiTheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </IconButton>

          <a
            className="hast-header-icon-link"
            href="https://github.com/hamsterbase/hamsterbase"
            onClick={() => trackEvent('click-link', { target: 'github' })}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('brand.github')}
            title={t('brand.github')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
            </svg>
          </a>
        </div>
      </header>

      <div className="hast-workspace">
        <InputPanel
          locale={locale}
          activeSampleId={activeSampleId}
          fileName={currentInput?.fileName}
          paperTheme={paperTheme}
          exportWidthPx={exportWidthPx}
          includeCredit={includeCredit}
          includeFrontmatter={includeFrontmatter}
          errorMessage={conversionError?.message ?? null}
          onReportError={handleReportError}
          onSelectFile={(file) => void handleSelectFile(file)}
          onSelectSample={handleUserSelectSample}
          onPaperThemeChange={setPaperTheme}
          onExportWidthChange={setExportWidthPx}
          onIncludeCreditChange={setIncludeCredit}
          onIncludeFrontmatterChange={setIncludeFrontmatter}
        />

        <OutputStage
          locale={locale}
          viewMode={viewMode}
          rawHtml={currentInput?.html ?? ''}
          markdown={formattedMarkdown}
          result={result}
          parsing={parsing}
          exportingZip={exportingZip}
          exportingPng={exportingPng}
          exportingPdf={exportingPdf}
          paperTheme={paperTheme}
          exportWidthPx={exportWidthPx}
          includeCredit={includeCredit}
          onViewModeChange={handleViewModeChange}
          onCopyMarkdown={() => void handleCopyMarkdown()}
          onDownloadMarkdown={handleDownloadMarkdown}
          onExportZip={() => void handleExportZip()}
          onExportPng={() => void handleExportPng()}
          onExportPdf={() => void handleExportPdf()}
          onLoadDefaultSample={() => handleUserSelectSample(SAMPLE_SNAPSHOTS[0]!)}
          onReportIssue={handleReportResult}
        />
      </div>

      <InfoSections locale={locale} />

      <CornerCta locale={locale} />
      {reportDraft && (
        <ReportIssueDialog
          locale={locale}
          draft={reportDraft}
          onClose={() => setReportDraft(null)}
        />
      )}
      <Toaster store={toastStore} closeLabel={t('toast.close')} />
    </div>
  );
}
