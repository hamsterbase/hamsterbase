import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { Event } from '@hamsterbase/foundation/event';

export interface ClipboardLink {
  url: string;
  title: string;
  token: string;
}
export interface SharedBookmark {
  name: string;
  title: string;
  url: string;
  createdAt: number;
}
export interface WebImportNative {
  platform: 'ios' | 'android' | 'harmony';
  readonly hideTranslationEntries?: boolean;
  readClipboard?(previous?: string, manual?: boolean): Promise<{ token?: string; text?: string }>;
  copy(text: string): Promise<{ token?: string }>;
  fetchUrlMetadata(url: string): Promise<string>;
  capture(url: string): Promise<{ file: File; url: string; title: string } | undefined>;
  openExternal(url: string): Promise<void>;
  sharedBookmarks?: {
    list(): Promise<SharedBookmark[]>;
    remove(name: string): Promise<void>;
  };
}

export interface WebImportHost {
  readonly _serviceBrand: undefined;
  readonly native?: WebImportNative;
  readonly enabled: boolean;
  readonly candidate?: ClipboardLink;
  readonly onDidChange: Event<void>;
  setEnabled(enabled: boolean): void;
  checkClipboard(): Promise<void>;
  dismiss(): void;
  paste(): Promise<string>;
}

export const IWebImportHost = createDecorator<WebImportHost>('hamsterbase.webImportHost');
