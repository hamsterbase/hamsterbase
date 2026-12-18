declare module '@hamsterbase-vendor/highlighter' {
  interface HighlightEventMap {
    readonly CLICK: string;
  }

  export class Highlighter {
    static readonly event: HighlightEventMap;

    constructor(options: {
      readonly $root: Document | HTMLElement;
      readonly wrapTag: string;
      readonly style: { readonly className: string };
      readonly exceptSelectors: readonly string[];
      readonly contentWindow: Window;
    });

    on(
      event: string,
      handler: (
        data: { readonly id: string },
        highlighter: Highlighter,
        event: MouseEvent | TouchEvent,
      ) => void,
    ): void;
    fromRange(
      range: Range,
      meta: {
        readonly textBefore: string;
        readonly textAfter: string;
        readonly temporary?: boolean;
      },
      highlightId?: string,
    ): unknown;
    getDoms(id?: string): HTMLElement[];
    getIdByDom(node: HTMLElement): string;
    addClass(className: string, id?: string): void;
    removeClass(className: string, id?: string): void;
    removeAll(): void;
    dispose(): void;
  }
}

declare module '@hamsterbase-vendor/marker' {
  interface SerializedRange {
    readonly textBefore: string;
    readonly text: string;
    readonly textAfter: string;
  }

  export class Marker {
    constructor(options: {
      readonly rootElement: Element;
      readonly document: Document;
      readonly charsToKeep: number;
    });

    serializeRange(range: Range): SerializedRange | null;
    batchDeserializeRange(serializedRanges: readonly SerializedRange[]): {
      readonly results: Partial<
        Record<number, { readonly range: Range; readonly tenThousandth: number }>
      >;
      readonly errors: Partial<Record<number, unknown>>;
    };
  }
}
