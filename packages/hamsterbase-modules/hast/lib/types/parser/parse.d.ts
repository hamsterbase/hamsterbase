import type { HtmlElement } from '../html-element/index.js';
import type { RichTextDocument } from './rast/types.js';
import type { RuleProvider } from './rule-provider.js';
import type { Diagnostic, RuleHit } from './rule-types.js';
import type { WebpageDocument } from './swast/swast.js';
export type ParsedDocument = WebpageDocument<RichTextDocument> | RichTextDocument;
export interface ParseResult<T = ParsedDocument> {
    status: 'ready' | 'unsupported' | 'failed';
    document: T | null;
    matchedRules: {
        swast: string[];
        rast: RuleHit[];
    };
    diagnostics: Diagnostic[];
}
export declare function parseWebpage(element: HtmlElement, options: {
    url: string;
    rules: RuleProvider;
    parseTime(timeString: string, format?: string): number;
}): Promise<ParseResult<WebpageDocument<RichTextDocument>>>;
export declare function parseHtml(element: HtmlElement, rules: RuleProvider, swastRule?: string): Promise<ParseResult<RichTextDocument>>;
export declare function failedResult(error: unknown): ParseResult;
