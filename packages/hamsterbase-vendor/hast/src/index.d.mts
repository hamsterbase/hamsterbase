export type { ParseResult, ParsedDocument } from './types/parser/parse.js';
export type { RichTextDocument } from './types/parser/rast/types.js';
export type { WebpageDocument } from './types/parser/swast/swast.js';
export type { ParseOptions } from './parse.mjs';
export declare const parseWebpage: typeof import('./parse.mjs').parseWebpage;
export declare const render: typeof import('./render.mjs').render;
