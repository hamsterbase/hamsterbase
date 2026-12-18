import type {
  AnnotationGroupBy,
  AnnotationSort,
  GlobalAnnotationEntry,
  WebpageAnnotationChanges,
  WebpageAnnotationColor,
  WebpageAnnotationGroup,
  WebpageId,
} from '@hamsterbase/domain';
import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
export type AnnotationSummaryPhase = 'idle' | 'loading' | 'ready' | 'error';

export interface AnnotationSummaryState {
  readonly phase: AnnotationSummaryPhase;
  readonly loaded: boolean;
  readonly totalCount: number;
  readonly visibleEntries: readonly GlobalAnnotationEntry[];
  readonly groups: readonly WebpageAnnotationGroup[];
  readonly groupBy: AnnotationGroupBy;
  readonly sort: AnnotationSort;
  readonly colors: readonly WebpageAnnotationColor[];
  readonly notesOnly: boolean;
  readonly filtered: boolean;
  readonly expandedKey?: string;
  readonly error?: string;
}

export function annotationEntryKey(webpageId: WebpageId, annotationId: string): string {
  return `${webpageId}:${annotationId}`;
}

/** 跨网页批注汇总页面状态与操作：按需读取全部网页批注，提供分组、排序、筛选与原位编辑。 */
export interface AnnotationSummaryService {
  readonly _serviceBrand: undefined;
  readonly state: AnnotationSummaryState;
  readonly onDidChange: Event<void>;
  ensureLoaded(): void;
  reload(): Promise<void>;
  setGroupBy(groupBy: AnnotationGroupBy): void;
  setSort(change: Partial<AnnotationSort>): void;
  toggleColor(color: WebpageAnnotationColor): void;
  setNotesOnly(notesOnly: boolean): void;
  resetFilters(): void;
  setExpanded(key: string | undefined): void;
  updateAnnotation(
    webpageId: WebpageId,
    annotationId: string,
    changes: WebpageAnnotationChanges,
  ): Promise<void>;
  deleteAnnotation(webpageId: WebpageId, annotationId: string): Promise<void>;
  copyAnnotation(text: string): Promise<void>;
  copyNote(note: string): Promise<void>;
  openWebpage(webpageId: WebpageId): Promise<void>;
  openAnnotation(webpageId: WebpageId, annotationId: string): Promise<void>;
}

export const IAnnotationSummaryService = createDecorator<AnnotationSummaryService>(
  'hamsterbase.annotationSummaryService',
);
