export interface DataAttributes {
  readonly [attribute: `data-${string}`]: string | number | boolean | undefined;
}
