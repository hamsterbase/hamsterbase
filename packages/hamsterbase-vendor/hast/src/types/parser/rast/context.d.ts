import type { HtmlElement } from '../../html-element/index.js';
import type { Mark, RastElement } from './types.js';
export interface RuleContext {
    element: HtmlElement;
    marks: Mark[];
    children(marks?: Mark[]): RastElement[];
}
