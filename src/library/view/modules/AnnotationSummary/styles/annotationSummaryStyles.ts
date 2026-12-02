import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { surfaceShadow } from '@/base/styles/surfaceShadow';

export const annotationSummaryStyles = {
  Root: 'flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface',
  Header:
    'relative grid h-11 min-h-11 flex-none grid-cols-[1fr_auto_1fr] items-center bg-surface pl-[18px] pr-2.5',
  HeaderTitleGroup: 'flex min-w-0 items-baseline gap-2',
  HeaderTitle: 'm-0 truncate font-ui text-[13px] font-medium leading-5 text-body',
  HeaderCount: 'font-ui text-[12px] font-normal leading-4 tabular-nums text-muted',
  HeaderCenter: 'flex items-center justify-center',
  HeaderRight: 'flex items-center justify-end gap-0.5',
  FilterButtonWrap: 'relative inline-flex',
  FilterDot:
    'pointer-events-none absolute right-[5px] top-[5px] size-[5px] rounded-full bg-accent shadow-[0_0_0_1.5px_var(--hb-surface)]',
  Scroll: 'min-h-0 flex-1 overflow-y-auto bg-surface',
  Empty: 'grid h-full min-h-[320px] place-items-center px-6 text-center',
  // 按网页分组：600px 居中无卡片阅读列。
  WebpageColumn: 'mx-auto w-full max-w-[648px] px-6 pb-24 pt-12',
  WebpageGroup: 'not-first:mt-[56px]',
  WebpageHeader: 'mb-5 flex flex-col items-start',
  WebpageTitle:
    'm-0 max-w-full border-0 bg-transparent p-0 text-left font-ui text-[16px] font-semibold leading-6 tracking-[-0.1px] text-ink transition-colors hover:text-accent focus-visible:outline-1 focus-visible:outline-accent',
  WebpageMeta: 'mt-0.5 flex items-center gap-1.5 font-ui text-[12px] leading-4 text-faint',
  // 按时间视图：宽屏下日期放左侧页边空白，窄屏自动折回上方。
  TimelineRoot: 'mx-auto w-full max-w-[960px] px-6 pb-24 pt-10',
  DaySection:
    'not-first:mt-11 grid grid-cols-1 gap-y-2 min-[860px]:grid-cols-[minmax(96px,1fr)_minmax(0,600px)_minmax(0,1fr)]',
  DayLabel:
    'font-ui text-[12px] font-medium leading-4 text-muted min-[860px]:justify-self-end min-[860px]:pr-10 min-[860px]:pt-3.5 min-[860px]:text-right',
  DaySubLabel:
    'ml-2 font-normal text-faint min-[860px]:ml-0 min-[860px]:mt-0.5 min-[860px]:block min-[860px]:text-[11px]',
  ItemList: 'flex flex-col gap-2.5',
  Item: cx(
    'hb-ann-summary-item relative -mx-4 rounded-[10px] px-4 py-3 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
    'hover:bg-soft focus-within:bg-soft data-[expanded=true]:bg-soft data-[tools-open=true]:bg-soft',
  ),
  QuoteButton:
    'block w-full border-0 bg-transparent p-0 text-left font-ui text-[15px] leading-[27px] text-body outline-none',
  QuoteContext: 'text-faint',
  Note: 'm-0 mt-2 whitespace-pre-wrap [overflow-wrap:anywhere] font-ui text-[14px] leading-[23px] text-ink',
  SourceLine: 'mt-2 flex items-center gap-1.5 font-ui text-[12px] leading-4 text-faint',
  SourceTitle:
    'min-w-0 truncate border-0 bg-transparent p-0 text-left text-muted transition-colors hover:text-ink',
  SourceTime: 'shrink-0 tabular-nums',
  // 悬停右上角浮出工具条。
  Tools: cx(
    'hb-ann-summary-tools absolute -top-3.5 right-3 z-10 flex items-center gap-0.5 rounded-[9px] bg-surface p-0.5',
    surfaceShadow,
  ),
  ToolButton:
    'grid size-[26px] place-items-center rounded-[7px] border-0 bg-transparent text-muted transition-colors hover:bg-soft hover:text-ink focus-visible:outline-1 focus-visible:outline-accent disabled:opacity-40',
  ToolSwatch: 'block size-3 rounded-full border border-(--hb-annotation-swatch-border)',
  ToolDivider: 'mx-0.5 h-3.5 w-[0.5px] bg-divider',
  // 原位展开备注编辑区。
  Editor: 'mt-3 rounded-[8px] bg-surface px-3 py-2.5',
  EditorInput:
    'block min-h-[24px] w-full resize-none overflow-hidden border-0 bg-transparent p-0 font-ui text-[14px] leading-[23px] text-ink placeholder:text-faint [field-sizing:content] whitespace-pre-wrap [overflow-wrap:anywhere] focus:outline-none',
  EditorFooter: 'mt-2.5 flex flex-wrap items-center gap-2',
  EditorColors: 'flex items-center gap-1',
  EditorColorButton:
    'grid size-5 place-items-center rounded-full border-0 bg-transparent p-0 transition-transform hover:scale-110 focus-visible:outline-1 focus-visible:outline-accent disabled:opacity-40',
  EditorColorDot: 'block size-3 rounded-full border border-(--hb-annotation-swatch-border)',
  EditorColorDotActive: 'shadow-[0_0_0_1.5px_var(--hb-surface),0_0_0_2.5px_var(--hb-faint)]',
  EditorHint: 'ml-auto font-ui text-[11px] text-faint',
  EditorActions: 'flex items-center gap-1.5',
  SecondaryButton: cx(
    font.UiSmall,
    'h-6 rounded-full border-0 bg-transparent px-2.5 font-[450] text-body hover:bg-soft disabled:opacity-40',
  ),
  PrimaryButton: cx(
    font.UiSmall,
    'h-6 rounded-full border-[0.5px] border-line bg-surface px-2.5 font-[450] text-ink shadow-[var(--hb-panel-shadow)] hover:bg-soft disabled:opacity-40',
  ),
  Error: cx(font.Metadata, 'm-0 mt-2 text-danger'),
  // 显示与筛选浮层。
  PopoverSection: 'flex flex-col gap-2',
  PopoverRow: 'flex items-center justify-between gap-2.5',
  PopoverLabel: 'font-ui text-[12px] font-medium leading-4 text-muted whitespace-nowrap',
  PopoverSubLabel: 'font-ui text-[11px] leading-4 text-faint',
  PopoverHeaderRow: 'flex items-center justify-between gap-2',
  PopoverReset:
    'border-0 bg-transparent p-0 font-ui text-[11px] font-medium text-accent hover:underline',
  PopoverSwatches: 'flex items-center gap-1.5',
  PopoverSwatchButton:
    'grid size-7 place-items-center rounded-[7px] border-0 bg-transparent p-0 transition-colors hover:bg-soft focus-visible:outline-1 focus-visible:outline-accent',
  PopoverSwatchButtonActive: 'bg-selected',
  PopoverSwatchCircle:
    'grid size-4 place-items-center rounded-full border border-(--hb-annotation-swatch-border)',
  PopoverDivider: 'my-2.5 h-[0.5px] border-0 bg-divider',
  PopoverToggleRow:
    'flex h-7 items-center gap-2 font-ui text-[13px] text-body cursor-pointer select-none',
  PopoverToggleIcon: 'size-3.5 shrink-0 text-muted',
  PopoverToggleLabel: 'min-w-0 flex-1 truncate',
} as const;
