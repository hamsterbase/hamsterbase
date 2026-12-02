import type { WebpageId } from '@/core/domainTypes';

export interface IndexedPage {
  readonly id: WebpageId;
  readonly asset: string;
  /** 标题、网址和标签组成的 JSON，与正文版本分别比较。 */
  readonly meta: string;
}

export type SearchIndexRequest =
  | { op: 'list' }
  | { op: 'remove'; ids: readonly string[] }
  | ({ op: 'put'; body: string } & IndexedPage)
  | ({ op: 'meta' } & IndexedPage)
  | { op: 'find'; query: string };

export type SearchIndexRows = readonly (readonly string[])[];
export type LocalSearchStorage = (request: SearchIndexRequest) => Promise<SearchIndexRows>;
