export declare const enum HtmlNodeType {
    Element = 1,
    Text = 3
}
export interface HtmlNode {
    nodeType: HtmlNodeType;
}
export interface HtmlText extends HtmlNode {
    text(): string;
}
export interface ReadonlyHtmlElement extends HtmlNode {
    nodeName: string;
    attr(attr: string): string | null;
    text(): string;
    clone(): HtmlElement;
    html(): string;
    query(selector: string): ReadonlyHtmlElement | null;
    queryAll(selector: string): Array<ReadonlyHtmlElement>;
    parent(): ReadonlyHtmlElement | null;
    children(): Array<ReadonlyHtmlElement | HtmlText>;
}
export interface HtmlElement extends ReadonlyHtmlElement {
    query(selector: string): HtmlElement | null;
    queryAll(selector: string): HtmlElement[];
    parent(): HtmlElement | null;
    children(): Array<HtmlElement | HtmlText>;
    remove(): void;
}
