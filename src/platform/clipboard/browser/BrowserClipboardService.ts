import type { ClipboardService } from '../common/clipboardService';

export class BrowserClipboardService implements ClipboardService {
  declare readonly _serviceBrand: undefined;
  writeText(text: string): Promise<void> {
    return navigator.clipboard.writeText(text);
  }
}
