import { headerTitleStyles } from '@/library/view/shared/styles/contentHeader';
import { readerInfoStyles } from '@/library/view/shared/styles/readerInfoStyles';
import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import './ebookReader.css';

export const ebookReaderStyles = {
  Header: 'hb-ebook-header',
  // 两边按右侧操作组对称留空，书架拖宽时保持标题居中并优先截断书名。
  Heading: cx(headerTitleStyles.Group, 'max-w-[min(360px,100cqi_-_12rem)] justify-self-center'),
  Title: headerTitleStyles.Title,
  PageLabel: cx(headerTitleStyles.Count, 'max-w-[min(18vw,180px)] shrink-0 truncate'),
  Stage:
    'hb-ebook-stage relative flex min-h-0 min-w-0 flex-1 items-stretch justify-center text-(--hb-body) [color-scheme:var(--hb-color-scheme)]',
  Viewport: 'relative h-full min-w-0 flex-1 focus-visible:outline-none',
  TurnButton:
    'group/turn flex [&[hidden]]:hidden w-12 flex-none items-center justify-center border-0 bg-transparent p-0 text-(--hb-body) opacity-25 transition-opacity hover:opacity-85 focus-visible:opacity-90 focus-visible:outline-none disabled:invisible',
  TurnIcon: 'rounded-full p-1.5 transition-colors group-hover/turn:bg-[rgba(127,127,127,0.12)]',
  EdgeHint:
    'pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 overflow-hidden rounded-lg border border-line bg-surface/95 px-3 py-2 text-ink shadow-[var(--hb-dialog-shadow)] backdrop-blur-sm',
  EdgeHintRow: cx(font.Ui, 'flex items-center gap-1 text-label font-medium whitespace-nowrap'),
  EdgeHintTrack: 'mt-1.5 block h-[2px] w-full overflow-hidden rounded-full bg-soft',
  EdgeHintBar:
    'block h-full w-full origin-left bg-accent [animation:hb-edge-progress_linear_forwards]',
  Status: 'pointer-events-none absolute inset-0 grid place-items-center px-6 text-center',
  StatusBox: cx(font.Ui, 'flex max-w-[420px] flex-col items-center gap-3 text-muted'),
  SidePanelBody: 'flex min-h-0 flex-1 flex-col overflow-y-auto -mx-1 px-1',
  // 搜索面板只在展开时挂载，不能继承侧栏过渡首帧的 hidden，否则快捷键打开时输入框无法聚焦。
  SearchPanel: 'visible flex min-h-0 flex-1 flex-col gap-2',
  SearchField:
    'flex h-8 shrink-0 items-center gap-1 rounded-control border-(length:--hub-hairline) border-line bg-surface pl-2.5 pr-1 focus-within:border-faint',
  SearchIcon: 'shrink-0 text-muted',
  SearchInput: cx(
    font.Ui,
    'h-full min-w-0 flex-1 border-0 bg-transparent px-1 text-ink outline-none placeholder:text-faint',
  ),
  SearchClear:
    'inline-grid size-6 shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-muted transition-colors hover:bg-soft hover:text-ink',
  SearchStatus: cx(font.Metadata, 'flex shrink-0 items-center gap-1.5 px-2.5 text-muted'),
  SearchRetry: 'cursor-pointer rounded border-0 bg-transparent px-1 text-accent hover:underline',
  SearchScroll: '-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-2',
  SearchResults: 'm-0 flex list-none flex-col gap-0.5 p-0',
  SearchHit:
    'flex w-full cursor-pointer flex-col gap-1 rounded-control border-0 px-2.5 py-2 text-left transition-colors focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent',
  SearchHitRest: 'bg-transparent hover:bg-soft',
  SearchHitSelected: 'bg-selected',
  SearchHitMeta: cx(font.Metadata, 'flex items-center gap-2 text-muted'),
  SearchHitChapter: 'min-w-0 flex-1 truncate',
  SearchHitPage: 'shrink-0 tabular-nums',
  SearchHitExcerpt: cx(font.Ui, 'line-clamp-3 text-body [overflow-wrap:anywhere]'),
  SearchHitMark:
    'rounded-[3px] bg-[color-mix(in_srgb,var(--hb-accent)_22%,transparent)] text-ink [box-decoration-break:clone]',
  InfoBody: 'py-2',
  InfoSummary: 'flex items-start justify-between gap-3',
  InfoHeader: readerInfoStyles.HeaderGroup,
  InfoTitle: readerInfoStyles.TitleText,
  InfoAuthors: cx(readerInfoStyles.SubtitleText, '[overflow-wrap:anywhere]'),
  MarkPopover: 'max-w-[min(388px,calc(100vw-24px))] p-1',
  AnchorBox: 'pointer-events-none fixed',
  NoteReadonly: cx(
    font.Ui,
    'block w-full cursor-text border-0 bg-transparent p-0 text-left whitespace-pre-wrap [overflow-wrap:anywhere] leading-[22px] text-ink',
  ),
} as const;
