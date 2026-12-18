import type { ReadonlyHtmlElement } from '../../../html-element/index.js';
import type { Time, WebpageDocument, Post } from '../swast.js';
import type { Diagnostic, RuleEntry } from '../../rule-types.js';
export type { WebpageDocument, Post };
export interface RuleParserContext {
    url: string;
    content: ReadonlyHtmlElement;
    report(diagnostic: Diagnostic): void;
    utils: {
        parseTime(timeString: string | undefined, format?: string): Time | undefined;
    };
}
export interface RuleParser {
    parse(webpage: RuleParserContext): WebpageDocument | null;
}
export type SwastRule = RuleEntry<RuleParser>;
