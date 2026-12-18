import type { FsDirectoryEntry } from '@hamsterbase-modules/synapse/providers/local-backend/fs';

export interface ReadPart {
  readonly size?: number;
  readonly handle?: string;
  readonly data?: string;
}

export interface MobileNativeBridge {
  readFile(options: { path?: string; handle?: string }): Promise<ReadPart>;
  writeFile(options: {
    path?: string;
    handle?: string;
    data: string;
    last: boolean;
  }): Promise<{ handle?: string }>;
  closeFile(options: { handle: string }): Promise<void>;
  rename(options: { source: string; destination: string }): Promise<void>;
  remove(options: { path: string }): Promise<void>;
  readdir(options: { path: string }): Promise<{ entries: FsDirectoryEntry[] }>;
  size(options: { path: string }): Promise<{ bytes: number }>;
  removeTree(options: { path: string }): Promise<void>;
  cleanTemporaryFiles(): Promise<void>;
  request(options: {
    id: string;
    url: string;
    method: string;
    headers: Record<string, string>;
    hasBody: boolean;
    reload: boolean;
    connectTimeout?: number;
  }): Promise<{ status: number; headers: Record<string, string> }>;
  abort(options: { id: string }): Promise<void>;
}
