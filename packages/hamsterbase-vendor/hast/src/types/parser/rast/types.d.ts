export type HeadingElementLevel = 1 | 2 | 3 | 4 | 5 | 6;
export interface RichTextDocument {
    type: 'RichTextDocument';
    body: Array<RastBlockElement>;
}
export interface HeadingElement {
    type: 'HeadingElement';
    level: HeadingElementLevel;
    content: Array<RastInlineElement>;
}
export interface BlockquoteElement {
    type: 'BlockquoteElement';
    content: Array<RastElement>;
}
export interface ParagraphElement {
    type: 'ParagraphElement';
    content: Array<RastInlineElement>;
}
export interface CodeBlockElement {
    type: 'CodeBlockElement';
    code: string;
    language?: string;
}
export interface MathLayoutElement {
    tag: 'span' | 'svg' | 'path';
    attributes: Record<string, string>;
    content: Array<string | MathLayoutElement>;
}
export type MathContent = {
    latex: string;
    layout?: never;
} | {
    latex?: never;
    layout: MathLayoutElement;
};
export type MathInlineElement = {
    type: 'MathInlineElement';
} & MathContent;
export type MathBlockElement = {
    type: 'MathBlockElement';
} & MathContent;
export interface ListElement {
    ordered?: boolean;
    type: 'ListElement';
    content: ListItemElement[];
}
export interface ImageElement {
    type: 'ImageElement';
    url: string;
    alt?: string;
    title?: string;
    role?: 'emoji';
}
export interface LivePhotoElement {
    type: 'LivePhotoElement';
    image: ImageElement;
    videoUrl: string;
}
export interface ImageGalleryElement {
    type: 'ImageGalleryElement';
    content: Array<ImageElement | LivePhotoElement>;
}
export interface VideoElement {
    type: 'VideoElement';
    url?: string;
    pageUrl?: string;
    poster?: string;
    title?: string;
}
export interface ListItemElement {
    type: 'ListItemElement';
    content: RastElement[];
}
export interface AdmonitionElement {
    type: 'AdmonitionElement';
    kind: 'info' | 'tip' | 'warning' | 'danger';
    title?: RastInlineElement[];
    content: RastBlockElement[];
}
export interface ReferenceCardElement {
    type: 'ReferenceCardElement';
    url: string;
    title?: RastInlineElement[];
    description?: RastInlineElement[];
    provider?: string;
}
export interface TableElement {
    type: 'TableElement';
    content: TableRowElement[];
}
export interface TableRowElement {
    type: 'TableRowElement';
    content: TableCellElement[];
}
export interface TableCellElement {
    type: 'TableCellElement';
    content: RastBlockElement[];
}
export interface BreakElement {
    type: 'BreakElement';
}
export type RastBlockElement = HeadingElement | ImageGalleryElement | LivePhotoElement | ParagraphElement | BlockquoteElement | AdmonitionElement | ReferenceCardElement | VideoElement | CodeBlockElement | MathBlockElement | TableElement | ListElement;
export type RastInlineElement = TextElement | ImageElement | BreakElement | MathInlineElement;
export type RastElement = RastBlockElement | RastInlineElement | ListItemElement | TableRowElement | TableCellElement;
export declare function isListItemElement(element: RastElement): element is ListItemElement;
export declare function isTableRowElement(element: RastElement): element is TableRowElement;
export declare function isTableCellElement(element: RastElement): element is TableCellElement;
export declare function isRastInlineElement(element: RastElement): element is RastInlineElement;
export interface BoldMark {
    type: 'BoldMark';
}
export interface CodeMark {
    type: 'CodeMark';
}
export interface LinkMark {
    type: 'LinkMark';
    href?: string;
}
export type Mark = BoldMark | CodeMark | LinkMark;
export interface TextElement {
    type: 'TextElement';
    value: string;
    marks: Mark[];
}
export * from './creator.js';
