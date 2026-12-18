import type { Codecs } from './types.js';
import type { Port } from './client/protocol.js';
import { workerService } from './worker-service.js';
export type {
  Codecs,
  RawInflate,
  RecordDecoder,
  HuffCdicTables,
} from './types.js';
export function startEbookWorker(options?: {
  readonly codecs?: Partial<Codecs>;
}) {
  workerService(self as unknown as Port, undefined, options?.codecs);
}
