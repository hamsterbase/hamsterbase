import { EbookError } from '../core/common.js';
import type { ResourceData } from '../types.js';

function transferBytes(bytes: Uint8Array, list: Transferable[]) {
  const copy = new Uint8Array(bytes);
  list.push(copy.buffer);
  return copy;
}
function transferResource(resource: ResourceData, list: Transferable[]) {
  return { ...resource, bytes: transferBytes(resource.bytes, list) };
}
export interface Port {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (e: MessageEvent) => void): void;
  removeEventListener(
    type: 'message',
    listener: (e: MessageEvent) => void
  ): void;
}
interface Message {
  type: 'call' | 'reply' | 'cancel' | 'event';
  id: number;
  name: string;
  args: any[];
  result?: any;
  error?: { code: EbookError['code']; message: string };
}
export class Rpc {
  private seq = 0;
  private pending = new Map<
    number,
    { resolve: (v: any) => void; reject: (e: unknown) => void }
  >();
  private controllers = new Map<number, AbortController>();
  private ended = false;
  private closeError?: EbookError;
  constructor(
    private port: Port,
    private handler: (
      name: string,
      args: any[],
      s: AbortSignal
    ) => Promise<unknown>,
    private event?: (name: string, args: any[]) => void
  ) {
    port.addEventListener('message', this.receive);
  }
  call<T = any>(
    name: string,
    args: unknown[] = [],
    s?: AbortSignal
  ): Promise<T> {
    if (s?.aborted)
      return Promise.reject(new EbookError('aborted', '请求已取消'));
    if (this.ended)
      return Promise.reject(
        this.closeError ?? new EbookError('aborted', '请求已取消')
      );
    const id = ++this.seq;
    const abort = () => {
      this.port.postMessage({ type: 'cancel', id });
      this.pending.get(id)?.reject(new EbookError('aborted', '请求已取消'));
      this.pending.delete(id);
    };
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      s?.addEventListener('abort', abort, { once: true });
      try {
        const transfer: Transferable[] = [];
        let payload = args;
        if (name === 'cacheSet' && args[1] instanceof Uint8Array)
          payload = [args[0], transferBytes(args[1], transfer)];
        if (name === 'cacheSetMany' && Array.isArray(args[0]))
          payload = [
            args[0].map((entry: { key: string; value: Uint8Array }) => ({
              key: entry.key,
              value: transferBytes(entry.value, transfer),
            })),
          ];
        this.port.postMessage(
          { type: 'call', id, name, args: payload },
          transfer
        );
      } catch (e) {
        this.pending.delete(id);
        reject(e);
      }
    }).finally(() => s?.removeEventListener('abort', abort));
  }
  emit(name: string, ...args: unknown[]) {
    if (!this.ended) this.port.postMessage({ type: 'event', name, args });
  }
  private receive = (event: MessageEvent<Message>) => {
    const { type, id, name, args, result, error } = event.data;
    if (type === 'event') {
      this.event?.(name, args);
      return;
    }
    if (type === 'cancel') {
      this.controllers.get(id)?.abort();
      return;
    }
    if (type === 'reply') {
      const task = this.pending.get(id);
      this.pending.delete(id);
      if (error) task?.reject(new EbookError(error.code, error.message));
      else if (task) task.resolve(result);
      else if (
        typeof ImageBitmap !== 'undefined' &&
        result instanceof ImageBitmap
      )
        result.close();
      return;
    }
    if (type !== 'call') return;
    const controller = new AbortController();
    this.controllers.set(id, controller);
    this.handler(name, args, controller.signal)
      .then((value) => {
        if (this.ended) return;
        const transfer: Transferable[] = [];
        if (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap)
          transfer.push(value);
        if (value instanceof Uint8Array) value = transferBytes(value, transfer);
        else if (name === 'resource' && value)
          value = transferResource(value as ResourceData, transfer);
        else if (
          name === 'inspect' &&
          typeof value === 'object' &&
          value &&
          'cover' in value &&
          value.cover
        )
          value = {
            ...value,
            cover: transferResource(value.cover as ResourceData, transfer),
          };
        this.port.postMessage({ type: 'reply', id, result: value }, transfer);
      })
      .catch((e: unknown) => {
        if (!this.ended)
          this.port.postMessage({
            type: 'reply',
            id,
            error: {
              code: e instanceof EbookError ? e.code : 'corrupted',
              message: e instanceof Error ? e.message : String(e),
            },
          });
      })
      .finally(() => this.controllers.delete(id));
  };
  dispose(error = new EbookError('aborted', '工作线程已关闭')) {
    if (!this.ended) this.closeError = error;
    this.ended = true;
    this.port.removeEventListener('message', this.receive);
    for (const c of this.controllers.values()) c.abort();
    this.controllers.clear();
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }
}
