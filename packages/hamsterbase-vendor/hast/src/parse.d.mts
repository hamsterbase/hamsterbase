import { type HtmlElement } from './types/html-element/index.js';
export interface ParseOptions {
    url: string;
    parseTime?(timeString: string, format?: string): number;
}
export declare function parseWebpage(input: string | Document | HtmlElement, options: ParseOptions): Promise<import("./index.mjs").ParseResult<import("./index.mjs").WebpageDocument<import("./index.mjs").RichTextDocument>>>;
