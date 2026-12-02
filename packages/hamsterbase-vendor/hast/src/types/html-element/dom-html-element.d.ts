import { HtmlElement, HtmlNodeType, HtmlText } from './types.js';
export declare class DomHtmlText implements HtmlText {
    private node;
    nodeType: HtmlNodeType;
    constructor(node: Text);
    text(): string;
}
export declare class DomHtmlElement implements HtmlElement {
    private node;
    nodeType: HtmlNodeType;
    constructor(node: Element);
    get nodeName(): string;
    attr(att: string): string | null;
    text(): string;
    remove(): void;
    query(selector: string): HtmlElement | null;
    clone(): HtmlElement;
    queryAll(selector: string): HtmlElement[];
    parent(): HtmlElement | null;
    children(): (HtmlElement | HtmlText)[];
    html(): string;
}
export declare function readonlyHtmlElement(element: HtmlElement): import('./types.js').ReadonlyHtmlElement;
