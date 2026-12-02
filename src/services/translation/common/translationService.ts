import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type {
  TranslationConfig,
  TranslationSettingsUpdate,
} from '@/base/webpage-translation/translationConfig';
import type { ReaderTranslation } from '@/base/webpage-translation/readerTranslation';

export interface TranslationService {
  readonly _serviceBrand: undefined;
  readonly config: TranslationConfig;
  readonly ready: boolean;
  readonly error?: string;
  readonly onDidChange: Event<void>;
  save(update: TranslationSettingsUpdate): Promise<void>;
  whenLocalWritesFinish(): Promise<void>;
  createReader(changed: () => void): ReaderTranslation;
  estimateCache(): Promise<number>;
  clearCache(): Promise<void>;
}
export const ITranslationService = createDecorator<TranslationService>(
  'hamsterbase.translationService',
);
