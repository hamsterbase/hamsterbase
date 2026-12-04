import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export type UpdateStage =
  | { status: 'disabled'; reason: 'build' | 'applications' }
  | { status: 'idle' | 'checking' | 'not-available' }
  | { status: 'available' | 'downloaded'; version: string; error?: string }
  | { status: 'installing'; version: string }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'error'; message: string };

export type AppUpdateState = UpdateStage & { currentVersion: string; automatic: boolean };

export interface AppUpdateCommands {
  ignore(version: string): Promise<void>;
  download(): Promise<void>;
  install(): Promise<void>;
}

export interface AppUpdateService extends AppUpdateCommands {
  readonly state: AppUpdateState;
  readonly onDidChange: Event<void>;
}

export const IAppUpdateService = createDecorator<AppUpdateService>('hamsterbase.appUpdate');
