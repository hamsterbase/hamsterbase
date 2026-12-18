import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { motion } from '@/base/styles/motion';
import { surfaceShadow } from '@/base/styles/surfaceShadow';

export const annotationStyles = {
  Sidebar: cx(
    'absolute inset-y-0 right-0 z-20 w-[clamp(260px,22vw,300px)] min-h-0 flex-none overflow-hidden bg-surface shadow-[var(--hb-panel-shadow)] @min-[680px]/details:relative @min-[680px]/details:shadow-none',
    motion.panelTransition,
  ),
  SidebarInner: 'flex h-full w-[calc(clamp(260px,22vw,300px)-1px)] min-h-0 flex-col',
  SidebarTabs: 'flex h-11 shrink-0 items-center gap-1 px-4',
  SidebarSurface: 'flex min-h-0 flex-1 flex-col px-4 pb-4 pt-2',
  // 不裁剪溢出：列表自行滚动，并通过负边距给卡片阴影留出空间。
  TabPanel:
    'flex min-h-0 flex-1 flex-col [animation:hb-fade-in_300ms_cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none',
  NoteIconSource: 'hidden',
  List: 'pointer-events-auto -mx-1 -mb-2 -mt-1 flex min-h-0 max-h-full flex-col gap-2 overflow-y-auto bg-transparent px-1 pb-2 pt-1 outline-none',
  Empty: cx(
    font.Ui,
    'pointer-events-auto grid min-h-0 flex-1 place-items-center content-center gap-1 px-5 text-center text-muted [&>p]:m-0 [&>span]:text-detail [&>span]:text-faint',
  ),
  Card: cx(
    'group/annotation relative shrink-0 rounded-[10px] border-[0.5px] border-transparent p-3 transition-colors duration-150 motion-reduce:transition-none',
    surfaceShadow,
  ),
  CardRest:
    'bg-surface focus-within:border-[color-mix(in_srgb,var(--hb-accent)_65%,var(--hb-line))]',
  CardActive:
    'bg-[color-mix(in_srgb,var(--hb-selected)_25%,var(--hb-surface))] focus-within:border-[color-mix(in_srgb,var(--hb-accent)_65%,var(--hb-line))]',
  CardColor: {
    yellow:
      '[--annotation-color:var(--hb-annotation-yellow)] [--annotation-line:var(--hb-annotation-check-yellow)]',
    green:
      '[--annotation-color:var(--hb-annotation-green)] [--annotation-line:var(--hb-annotation-check-green)]',
    blue: '[--annotation-color:var(--hb-annotation-blue)] [--annotation-line:var(--hb-annotation-check-blue)]',
    pink: '[--annotation-color:var(--hb-annotation-pink)] [--annotation-line:var(--hb-annotation-check-pink)]',
    purple:
      '[--annotation-color:var(--hb-annotation-purple)] [--annotation-line:var(--hb-annotation-check-purple)]',
  },
  QuoteButton: cx(
    font.Ui,
    'block w-full border-0 bg-transparent p-0 pr-6 text-left leading-[24px] text-body hover:text-ink outline-none',
  ),
  QuoteText:
    'min-w-0 break-words rounded-sm bg-[color-mix(in_srgb,var(--annotation-color)_var(--hb-annotation-tint),var(--hb-surface))] px-0.5 py-0.5 [box-decoration-break:clone]',
  QuoteUnderline:
    'break-words underline decoration-[var(--annotation-line)] decoration-2 underline-offset-[3px] [:root[data-theme=dark]_&]:decoration-[var(--annotation-color)]',
  MoreButton:
    'absolute right-2 top-2 grid size-6 place-items-center rounded-md border-0 bg-transparent text-muted hover:bg-soft hover:text-ink focus-visible:outline-1 focus-visible:outline-accent',
  Note: cx(font.Ui, 'm-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-[22px] text-ink'),
  NoteSection: 'mt-3',
  Editor: 'mt-3',
  NoteInput: cx(
    font.Ui,
    'block min-h-[22px] w-full resize-none overflow-hidden border-0 bg-transparent p-0 whitespace-pre-wrap [overflow-wrap:anywhere] [field-sizing:content] leading-[22px] text-ink placeholder:text-faint focus:outline-none',
  ),
  CardActions: 'mt-3 flex items-center justify-end gap-2',
  Error: cx(font.Metadata, 'm-0 mt-2 text-danger'),
  Composer:
    'absolute z-20 max-h-[calc(100%-52px)] overflow-y-auto rounded-panel border border-line bg-surface p-1 shadow-[var(--hb-dialog-shadow)]',
  Toolbar: 'flex h-8 flex-nowrap items-center gap-1 px-1',
  ToolbarDivider: 'mx-1',
  ComposerEditor: 'px-2 pb-2 pt-3',
  ComposerActions: 'mt-4 flex items-center justify-end gap-2',
  ColorPicker: 'flex flex-none items-center gap-1 px-1 py-1',
  ColorButton:
    'grid size-6 flex-none place-items-center rounded-md border-0 bg-transparent transition-colors hover:bg-soft focus-visible:outline-1 focus-visible:outline-accent disabled:opacity-40',
  ColorSwatch:
    'grid size-3.5 place-items-center rounded-full border border-(--hb-annotation-swatch-border)',
  ColorCheck: 'size-2.5',
  // 浅色圆点使用同色系深色勾选，明暗主题保持相同对比度。
  ColorCheckTone: {
    yellow: 'text-(--hb-annotation-check-yellow)',
    green: 'text-(--hb-annotation-check-green)',
    blue: 'text-(--hb-annotation-check-blue)',
    pink: 'text-(--hb-annotation-check-pink)',
    purple: 'text-(--hb-annotation-check-purple)',
  },
  Color: {
    yellow: 'bg-(--hb-annotation-yellow)',
    green: 'bg-(--hb-annotation-green)',
    blue: 'bg-(--hb-annotation-blue)',
    pink: 'bg-(--hb-annotation-pink)',
    purple: 'bg-(--hb-annotation-purple)',
  },
  SecondaryButton: cx(
    font.UiSmall,
    'h-7 rounded-full border-0 bg-transparent px-3 font-[450] text-body hover:bg-soft disabled:opacity-40',
  ),
  PrimaryButton: cx(
    font.UiSmall,
    'h-7 rounded-full border-[0.5px] border-line bg-surface px-3 font-[450] text-ink shadow-[var(--hb-panel-shadow)] hover:bg-soft disabled:opacity-40',
  ),
} as const;
