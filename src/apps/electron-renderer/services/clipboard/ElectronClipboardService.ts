import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { ClipboardService } from '@/platform/clipboard/common/clipboardService';

export class ElectronClipboardService implements ClipboardService {
  declare readonly _serviceBrand: undefined;
  constructor(private readonly bridge: ElectronBridge) {}
  writeText(text: string) {
    return this.bridge.clipboard.writeText(text);
  }
}
