import type { EbookAnnotationStyle, WebpageAnnotation } from '@hamsterbase/domain';
export interface ReaderAnnotation extends Pick<
  WebpageAnnotation,
  'id' | 'color' | 'text' | 'note' | 'createdAt' | 'updatedAt'
> {
  readonly style?: EbookAnnotationStyle;
  readonly chapter?: { readonly id: string; readonly title: string };
  readonly pageLabel?: string;
}

export function annotationsMarkdown(
  items: readonly Pick<ReaderAnnotation, 'text' | 'note'>[],
): string {
  return items
    .map(({ text, note }) => {
      const quote = text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
      return note.trim() ? `${quote}\n\n${note.trim()}` : quote;
    })
    .join('\n\n');
}
