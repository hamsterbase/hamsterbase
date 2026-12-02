import { AdmonitionElement, BreakElement, CodeBlockElement, HeadingElement, HeadingElementLevel, ImageElement, ListElement, ListItemElement, ParagraphElement, RastElement, RastInlineElement, RichTextDocument, BlockquoteElement, BoldMark, CodeMark, LinkMark, Mark, MathInlineElement, MathBlockElement, RastBlockElement, ReferenceCardElement, TableCellElement, TableElement, TableRowElement, TextElement, VideoElement } from './types.js';
export declare function textElement(value: string, marks: Mark[]): TextElement;
export declare function breakElement(): BreakElement;
export declare function boldMark(): BoldMark;
export declare function codeMark(): CodeMark;
export declare function linkMark(href?: string): LinkMark;
export declare function headingElement(level: HeadingElementLevel, content: Array<RastInlineElement>): HeadingElement;
export declare function blockquoteElement(content: Array<RastBlockElement>): BlockquoteElement;
export declare function admonitionElement(kind: AdmonitionElement['kind'], content: Array<RastBlockElement>, title?: Array<RastInlineElement>): AdmonitionElement;
export declare function referenceCardElement(url: string, fields: Omit<ReferenceCardElement, 'type' | 'url'>): ReferenceCardElement;
export declare function richTextDocument(body: Array<RastBlockElement>): RichTextDocument;
export declare function paragraphElement(content: Array<RastInlineElement>): ParagraphElement;
export declare function codeBlockElement(code: string, language?: string): CodeBlockElement;
export declare function listElement(content: Array<ListItemElement>, ordered?: boolean): ListElement;
export declare function listItemElement(content: Array<RastElement>): ListItemElement;
export declare function tableElement(content: Array<TableRowElement>): TableElement;
export declare function tableRowElement(content: Array<TableCellElement>): TableRowElement;
export declare function tableCellElement(content: Array<RastBlockElement>): TableCellElement;
export declare function imageElement(url: string, option: {
    alt?: string;
    title?: string;
}): ImageElement;
export declare function videoElement(url: string | undefined, option?: {
    pageUrl?: string;
    poster?: string;
    title?: string;
}): VideoElement;
export declare function mathInlineElement(latex: string): MathInlineElement;
export declare function mathBlockElement(latex: string): MathBlockElement;
