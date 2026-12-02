import { createDecorator } from '@hamsterbase/foundation/instantiation';
export interface ClipboardService {
  readonly _serviceBrand: undefined;
  writeText(text: string): Promise<void>;
}
export const IClipboardService = createDecorator<ClipboardService>('hamsterbase.clipboard');
