import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { SmartView, SmartViewInput } from '@/core/smartViewModels';
import type { BuiltinWebpageSorts, WebpageListScope, WebpageSort } from '@/core/webpageSort';
export interface SmartViewState {
  readonly ready: boolean;
  readonly syncing?: boolean;
  readonly views: readonly SmartView[];
  readonly builtinSorts: Readonly<BuiltinWebpageSorts>;
  readonly error?: string;
}
export interface SmartViewService {
  whenLocalWritesFinish(): Promise<void>;
  readonly _serviceBrand: undefined;
  readonly onDidChange: Event<void>;
  getState(): SmartViewState;
  setSort(scope: WebpageListScope, change: Partial<WebpageSort>): Promise<void>;
  createView(input: SmartViewInput): Promise<string>;
  updateView(id: string, patch: Partial<SmartViewInput>): Promise<void>;
  deleteView(id: string): Promise<void>;
  moveView(id: string, toIndex: number): Promise<void>;
}
export const ISmartViewService = createDecorator<SmartViewService>('hamsterbase.smartViewService');
