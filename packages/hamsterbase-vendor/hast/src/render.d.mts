import type { ParsedDocument } from './types/parser/parse.js';
export interface RenderOptions {
    locale?: string;
}
export declare function render(document: ParsedDocument, options?: RenderOptions): Promise<string>;
