import { localize } from '@/base/locales/nls';
import { getChromeApi, isChromeExtensionEnvironment } from '../common/chromeApi';
import { deletePendingClip, readPendingClip, type PendingClipRecord } from '../common/clipStore';
import {
  EXTENSION_SAVED_URLS_KEY,
  type ExtensionRuntimeMessage,
  type ExtensionSavedUrlsIndex,
  type RecaptureTabResponse,
} from '../common/extensionClipStorage';
import type { ExtensionHostService } from '../common/extensionHost';

export class ChromeExtensionHostService implements ExtensionHostService {
  readonly _serviceBrand = undefined;
  readonly isExtension = isChromeExtensionEnvironment();

  readPendingClip(clipId: string): Promise<PendingClipRecord | undefined> {
    if (!this.isExtension) return Promise.resolve(undefined);
    return readPendingClip(clipId);
  }

  deletePendingClip(clipId: string): Promise<void> {
    if (!this.isExtension) return Promise.resolve();
    return deletePendingClip(clipId);
  }

  async recaptureTab(tabId: number): Promise<PendingClipRecord | undefined> {
    const chrome = getChromeApi();
    if (!chrome) return undefined;
    const message: ExtensionRuntimeMessage = { type: 'recapture-tab', tabId };
    const response = await chrome.runtime.sendMessage<RecaptureTabResponse>(message);
    if (!response?.ok || !response.clipId) {
      throw new Error(localize('extension.recaptureFailed'));
    }
    return readPendingClip(response.clipId);
  }

  async publishSavedUrls(libraryId: string, urls: Record<string, string>): Promise<void> {
    const chrome = getChromeApi();
    if (!chrome) return;
    const index: ExtensionSavedUrlsIndex = {
      libraryId,
      urls,
      updatedAt: Date.now(),
    };
    await chrome.storage.local.set({ [EXTENSION_SAVED_URLS_KEY]: index });
    const message: ExtensionRuntimeMessage = { type: 'refresh-badges' };
    await chrome.runtime.sendMessage(message).catch(() => undefined);
  }

  onBackgroundImportRequest(handler: (clipId: string) => Promise<string | undefined>): () => void {
    const chrome = getChromeApi();
    if (!chrome) return () => undefined;
    const listener = (
      message: unknown,
      _sender: unknown,
      sendResponse: (response?: unknown) => void,
    ): boolean | void => {
      if (
        !message ||
        typeof message !== 'object' ||
        (message as ExtensionRuntimeMessage).type !== 'import-pending-clip'
      ) {
        return;
      }
      const clipId = (message as Extract<ExtensionRuntimeMessage, { type: 'import-pending-clip' }>)
        .clipId;
      void handler(clipId)
        .then((webpageId) => sendResponse({ ok: Boolean(webpageId), webpageId }))
        .catch((error) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      return true;
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }
}

export class NoopExtensionHostService implements ExtensionHostService {
  readonly _serviceBrand = undefined;
  readonly isExtension = false;

  readPendingClip(): Promise<PendingClipRecord | undefined> {
    return Promise.resolve(undefined);
  }

  deletePendingClip(): Promise<void> {
    return Promise.resolve();
  }

  recaptureTab(): Promise<PendingClipRecord | undefined> {
    return Promise.resolve(undefined);
  }

  publishSavedUrls(): Promise<void> {
    return Promise.resolve();
  }

  onBackgroundImportRequest(): () => void {
    return () => undefined;
  }
}
