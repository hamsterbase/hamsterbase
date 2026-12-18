import type { SnapshotFormat } from '@hamsterbase-modules/snapshot-parser';
import type { FaqId } from './components/InfoSections';
import type { OutputViewMode } from './components/OutputStage';
import type { PaperTheme } from './converter/readerDocumentHtml';
import type { SampleSnapshotId } from './converter/samples';
import type { SupportedLocale } from './i18n/messages';

const UMAMI_SCRIPT_URL = 'https://u.hamsterbase.com/script.js';
const UMAMI_WEBSITE_ID = '5232aaba-3ce9-4f65-b4fc-78829b33ba93';

type ExportSettings = {
  readonly paper: PaperTheme;
  readonly width: number;
  readonly credit: boolean;
};

// 隐私约束：事件属性只能是固定枚举或数字，禁止加入文件名、原网址、标题、错误信息等任何来自用户快照的内容。
type AnalyticsEvents = {
  'select-sample': { readonly sample: SampleSnapshotId };
  'open-file': { readonly format: SnapshotFormat | 'unsupported' };
  'switch-view': { readonly view: OutputViewMode };
  'copy-markdown': { readonly frontmatter: boolean };
  'download-markdown': { readonly frontmatter: boolean };
  'download-zip': { readonly frontmatter: boolean; readonly images: number };
  'export-png': ExportSettings;
  'export-pdf': ExportSettings;
  'change-locale': { readonly locale: SupportedLocale };
  'toggle-theme': { readonly theme: 'light' | 'dark' };
  'open-report': { readonly from: 'toolbar' | 'error' };
  'submit-report': undefined;
  'open-faq': { readonly question: FaqId };
  'click-link': { readonly target: 'logo' | 'github' | 'cta' };
};

export type AnalyticsEventName = keyof AnalyticsEvents;

type EventArgs<K extends AnalyticsEventName> = AnalyticsEvents[K] extends undefined
  ? []
  : [AnalyticsEvents[K]];

declare global {
  interface Window {
    umami?: {
      track: (event: string, data?: Record<string, string | number | boolean>) => unknown;
    };
  }
}

function isProductionHost(hostname: string): boolean {
  return hostname.toLowerCase() === 'snapshot.hamsterbase.com';
}

export function loadAnalytics(): void {
  if (window.location.protocol !== 'https:' || !isProductionHost(window.location.hostname)) return;
  const script = document.createElement('script');
  script.defer = true;
  script.src = UMAMI_SCRIPT_URL;
  script.dataset.websiteId = UMAMI_WEBSITE_ID;
  script.dataset.doNotTrack = 'true';
  script.dataset.excludeHash = 'true';
  document.head.append(script);
}

export function trackEvent<K extends AnalyticsEventName>(name: K, ...args: EventArgs<K>): void {
  try {
    window.umami?.track(name, args[0] as Record<string, string | number | boolean> | undefined);
  } catch {
    // 统计脚本出错不能影响转换功能。
  }
}
