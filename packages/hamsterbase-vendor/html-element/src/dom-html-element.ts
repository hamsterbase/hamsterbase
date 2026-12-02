import { HtmlElement, HtmlNode, HtmlNodeType, HtmlText } from './types.js';

export class DomHtmlText implements HtmlText {
  public nodeType: HtmlNodeType = HtmlNodeType.Text;
  constructor(private node: Text) {}

  text(): string {
    return this.node.nodeValue ?? '';
  }
}

export class DomHtmlElement implements HtmlElement {
  public nodeType: HtmlNodeType = HtmlNodeType.Element;
  constructor(private node: Element) {}

  get nodeName(): string {
    return this.node.nodeName;
  }
  attr(att: string): string | null {
    return this.node.getAttribute(att);
  }

  text(): string {
    return this.node.textContent ?? '';
  }

  remove(): void {
    this.node.remove();
  }

  query(selector: string): HtmlElement | null {
    const e = this.node.querySelector(selector);
    if (e) {
      return new DomHtmlElement(e);
    }
    return null;
  }

  clone(): HtmlElement {
    return new DomHtmlElement(this.node.cloneNode(true) as Element);
  }

  queryAll(selector: string): HtmlElement[] {
    return Array.from(this.node.querySelectorAll(selector)).map(
      (e) => new DomHtmlElement(e)
    );
  }

  parent(): HtmlElement | null {
    const e = this.node.parentElement;
    if (e) {
      return new DomHtmlElement(e);
    }
    return null;
  }

  children(): (HtmlElement | HtmlText)[] {
    return Array.from(this.node.childNodes)
      .map((e): HtmlElement | HtmlNode | null => {
        if (e.nodeType === HtmlNodeType.Text) {
          return new DomHtmlText(e as Text);
        }
        if (e.nodeType === HtmlNodeType.Element) {
          return new DomHtmlElement(e as Element);
        }
        return null;
      })
      .filter((o): o is HtmlElement | HtmlText => !!o);
  }

  html() {
    return this.node.outerHTML;
  }
}

/** Queries stay read-only; clone() explicitly creates an owned mutable subtree. */
export function readonlyHtmlElement(element: HtmlElement): import('./types.js').ReadonlyHtmlElement {
  const wrap = (value: HtmlElement | null) => value ? readonlyHtmlElement(value) : null;
  return Object.freeze({
    nodeType: element.nodeType,
    nodeName: element.nodeName,
    attr: (name: string) => element.attr(name),
    text: () => element.text(),
    html: () => element.html(),
    clone: () => element.clone(),
    query: (selector: string) => wrap(element.query(selector)),
    queryAll: (selector: string) => element.queryAll(selector).map(readonlyHtmlElement),
    parent: () => wrap(element.parent()),
    children: () => element.children().map(child => child.nodeType === HtmlNodeType.Text ? Object.freeze({ nodeType: child.nodeType, text: () => (child as HtmlText).text() }) : readonlyHtmlElement(child as HtmlElement)),
  });
}
