export type { ParseResult, ParsedDocument } from './types/parser/parse.js';
export type { ImageElement, ImageGalleryElement, ListElement, LivePhotoElement, RastBlockElement, RastElement, RastInlineElement, RichTextDocument, TableElement, } from './types/parser/rast/types.js';
export type { Author, Discussion, Post, Time, WebpageDocument, } from './types/parser/swast/swast.js';
export type { ParseOptions } from './parse.mjs';
export type { RenderOptions } from './render.mjs';
export { enableLivePhotos } from './types/render/live-photo.js';
export declare const parseWebpage: typeof import('./parse.mjs').parseWebpage;
export declare const render: typeof import('./render.mjs').render;
