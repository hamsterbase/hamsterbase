import { readerInfoStyles } from '@/library/view/shared/styles/readerInfoStyles';
export const webpageInfoStyles = {
  Root: '-mx-2 flex h-full min-h-0 flex-col overflow-y-auto bg-transparent px-2',
  Fields: 'py-2',
  Scroll: 'm-0 flex flex-col gap-6',
  HeaderGroup: readerInfoStyles.HeaderGroup,
  TitleText: readerInfoStyles.TitleText,
  UrlText: readerInfoStyles.SubtitleText,
  // 链接编辑态使用正文色，过长时限制高度并滚动。
  UrlEditor: 'max-h-[116px] [&_textarea]:text-body',
  UrlHost: 'text-body',
  InlineAction: 'ml-1',
  TagSection: 'min-w-0',
  TagSectionTitle: 'hb-tag-section-title',
  TagSectionContent: 'm-0 min-w-0 pt-2',
  SnapshotMeta:
    'm-0 flex flex-col gap-1 pt-2 font-ui text-[12px] leading-4 tabular-nums text-muted',
  SnapshotMetaRow: 'flex flex-wrap items-center gap-x-1.5 gap-y-0.5',
  Placeholder: 'grid min-h-0 flex-1 place-items-center px-5 text-center',
} as const;
