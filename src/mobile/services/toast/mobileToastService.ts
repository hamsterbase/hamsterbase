import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export type MobileToastVariant = 'info' | 'success' | 'error';

export interface MobileToastAction {
  readonly label: string;
  readonly run: () => Promise<void> | void;
}

export interface MobileToastOptions {
  readonly message: string;
  readonly variant?: MobileToastVariant;
  readonly action?: MobileToastAction;
  readonly durationMs?: number;
}

export interface MobileToastItem {
  readonly id: number;
  readonly message: string;
  readonly variant: MobileToastVariant;
  readonly action?: MobileToastAction;
  readonly busy: boolean;
}

export interface MobileToastService {
  readonly _serviceBrand: undefined;
  readonly current: MobileToastItem | undefined;
  readonly onDidChange: Event<void>;
  show(options: MobileToastOptions): void;
  dismiss(id?: number): void;
  runAction(id: number): Promise<void>;
}

export const IMobileToastService = createDecorator<MobileToastService>(
  'hamsterbase.mobile.toastService',
);
