import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export interface MobileUpdateManifest {
  readonly version: string;
  readonly url: string;
}

export interface MobileAppUpdateNative {
  readonly currentVersion?: string;
  readonly canCheckUpdates: boolean;
  fetchManifest(): Promise<MobileUpdateManifest>;
  openDownload(url: string): Promise<void>;
}

export type MobileUpdateCheckResult =
  | { readonly status: 'disabled' }
  | { readonly status: 'not-available' }
  | { readonly status: 'available'; readonly version: string }
  | { readonly status: 'error'; readonly message: string };

export interface MobileAppUpdateService {
  readonly supported: boolean;
  readonly canCheckUpdates: boolean;
  readonly currentVersion?: string;
  readonly automatic: boolean;
  readonly checking: boolean;
  readonly prompt?: MobileUpdateManifest;
  readonly onDidChange: Event<void>;
  setAutomatic(enabled: boolean): void;
  check(manual?: boolean): Promise<MobileUpdateCheckResult | undefined>;
  acceptPrompt(): Promise<void>;
  ignorePrompt(): void;
}

export const IMobileAppUpdateService = createDecorator<MobileAppUpdateService>(
  'hamsterbase.mobile.appUpdate',
);
