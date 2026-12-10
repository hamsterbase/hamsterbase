import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { InboxServerState } from '@/core/inboxServer';

export interface InboxServerService {
  readonly state: InboxServerState;
  readonly onDidChange: Event<void>;
  setEnabled(enabled: boolean): Promise<InboxServerState>;
  regenerateToken(): Promise<InboxServerState>;
}

export const IInboxServerService = createDecorator<InboxServerService>('hamsterbase.inboxServer');
