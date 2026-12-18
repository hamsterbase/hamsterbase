import { createTranslationBatches } from './batches.js';
import type {
  Translator,
  TranslationCache,
  TranslationInput,
  TranslationPart,
  TranslationResult,
  TranslatorOptions,
} from './interface.js';
import { read, write } from './kv.js';
import { TranslationError } from './provider.js';

type Failure = Extract<TranslationResult, { status: 'failed' }>;

// Navigation changes dispatch priority, never the lifetime of a live request.
export function createTranslator<T extends TranslationInput>({
  provider,
  cache,
  onStart,
  onResult,
  validate,
  maxCharacters = 1200,
  maxBlocks = 8,
  maxConcurrent = 2,
  timeoutMs = 30_000,
}: TranslatorOptions<T>): Translator<T> {
  if (
    timeoutMs > 2_147_483_647 ||
    ![maxCharacters, maxBlocks, maxConcurrent, timeoutMs].every(
      (n) => Number.isSafeInteger(n) && n > 0
    )
  )
    throw new RangeError('翻译任务参数无效');

  interface Pending {
    block: T;
    translations?: string[];
    received: number;
    blocked?: Failure;
  }
  interface Part {
    input: TranslationPart;
    owner: Pending;
  }
  interface Batch {
    parts: Part[];
    attempt: number;
  }
  const pending = new Map<string, Pending>();
  const active = new Set<AbortController>();
  const retries = new Map<ReturnType<typeof setTimeout>, Part[]>();
  const writes = new Set<Promise<void>>();
  let visible = new Set<string>();
  let queue: Batch[] = [];
  let paused = false;
  let disposed = false;

  // A late response or KV read must not complete a newer job for the same ID.
  const live = (owner: Pending) => pending.get(owner.block.id) === owner;

  function finish(owner: Pending, result: TranslationResult) {
    if (!live(owner)) return;
    pending.delete(owner.block.id);
    onResult(owner.block, result);
  }

  function fail(parts: Part[], failure: Failure) {
    for (const { owner } of parts) finish(owner, failure);
  }

  // Drop unsent work, including pending KV lookups. Requests already in flight
  // can still succeed but must not enqueue retries for the rejected config.
  function stopQueue(failure: Failure) {
    const waiting = new Set<Pending>();
    for (const owner of pending.values()) {
      owner.blocked = failure;
      if (!owner.translations) waiting.add(owner);
    }
    for (const batch of queue)
      for (const { owner } of batch.parts) waiting.add(owner);
    queue = [];
    for (const [timer, parts] of retries) {
      clearTimeout(timer);
      for (const { owner } of parts) waiting.add(owner);
    }
    retries.clear();
    for (const owner of waiting) finish(owner, failure);
  }

  function valid(owner: Pending, text: string) {
    try {
      return !validate || validate(owner.block, text);
    } catch {
      finish(owner, {
        status: 'failed',
        code: 'validation',
        error: '译文校验失败',
      });
      return false;
    }
  }

  function retry(parts: Part[], attempt: number) {
    parts = parts.filter(({ owner }) => {
      if (owner.blocked) finish(owner, owner.blocked);
      return live(owner);
    });
    if (!parts.length) return;
    // Backoff doesn't occupy a request slot. Recheck priority on dispatch.
    const timer = setTimeout(() => {
      retries.delete(timer);
      queue.push({ parts, attempt });
      pump();
    }, 300 * attempt);
    retries.set(timer, parts);
  }

  function accept({ input, owner }: Part, text: string) {
    const translated = owner.translations!;
    translated[input.index] = text;
    if (++owner.received !== input.count) return;
    const full = translated.join('');
    if (!valid(owner, full)) {
      finish(owner, {
        status: 'failed',
        code: 'validation',
        error: '译文校验失败',
      });
      return;
    }
    if (cache && live(owner)) {
      const writing = write(cache, owner.block, full);
      writes.add(writing);
      void writing.then(() => writes.delete(writing));
    }
    finish(owner, { status: 'translated', text: full, cached: false });
  }

  async function send(parts: Part[], attempt: number) {
    const controller = new AbortController();
    active.add(controller);
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const started: T[] = [];
    for (const { owner } of parts) {
      if (owner.translations) continue;
      owner.translations = [];
      started.push(owner.block);
    }
    try {
      if (started.length) onStart?.(started);
      if (disposed) return;
      // A custom provider may ignore the signal. Release the slot even then.
      const { signal } = controller;
      const aborted = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
      });
      const answers = await Promise.race([
        provider(
          parts.map((p) => p.input),
          signal
        ),
        aborted,
      ]);
      if (disposed) return;
      const missing = parts.filter((part, i) => {
        if (!live(part.owner)) return false;
        const text = answers[i];
        if (typeof text !== 'string' || !text.trim()) return true;
        accept(part, text);
        return false;
      });
      if (disposed || !missing.length) return;
      if (attempt < 2) retry(missing, attempt + 1);
      else
        fail(missing, {
          status: 'failed',
          code: 'response',
          error: '接口未返回完整译文',
        });
    } catch (error) {
      if (disposed) return;
      if (controller.signal.aborted) {
        fail(parts, {
          status: 'failed',
          code: 'timeout',
          error: '翻译请求超时（' + timeoutMs / 1000 + ' 秒）',
        });
        return;
      }
      const cause =
        error instanceof TranslationError
          ? error
          : new TranslationError(
              '请求失败，请检查地址和跨域设置',
              true,
              'network'
            );
      if (cause.retryable && attempt < 2) return retry(parts, attempt + 1);
      const failure: Failure = {
        status: 'failed',
        code: cause.code,
        error: cause.message,
        httpStatus: cause.httpStatus,
      };
      if (
        !cause.retryable &&
        (cause.code === 'configuration' || cause.code === 'provider')
      )
        stopQueue(failure);
      fail(parts, failure);
    } finally {
      clearTimeout(timeout);
      active.delete(controller);
      pump();
    }
  }

  let dispatching = false;
  function pump() {
    // onStart may synchronously add work. Keep the original dispatch first.
    if (dispatching) return;
    dispatching = true;
    try {
      while (
        !paused &&
        !disposed &&
        active.size < maxConcurrent &&
        queue.length
      ) {
        const priority = queue.findIndex(({ parts }) =>
          parts.some(({ input, owner }) => visible.has(input.id) && live(owner))
        );
        const [batch] = queue.splice(Math.max(0, priority), 1);
        const parts = batch.parts.filter(({ owner }) => live(owner));
        if (parts.length) void send(parts, batch.attempt);
      }
    } finally {
      dispatching = false;
    }
  }

  function enqueue(owners: Pending[]) {
    const blocks = owners.filter(live).map((owner) => owner.block);
    for (const batch of createTranslationBatches(blocks, {
      maxCharacters,
      maxBlocks,
    })) {
      const parts = batch.map((input) => ({
        input,
        owner: pending.get(input.id)!,
      }));
      queue.push({ parts, attempt: 0 });
    }
    pump();
  }

  async function lookup(store: TranslationCache<T>, owners: Pending[]) {
    const hits = await Promise.all(
      owners.map((owner) => read(store, owner.block))
    );
    const misses: Pending[] = [];
    owners.forEach((owner, i) => {
      if (!live(owner)) return;
      const text = hits[i];
      if (text && valid(owner, text))
        finish(owner, { status: 'translated', text, cached: true });
      else misses.push(owner);
    });
    enqueue(misses);
  }

  return {
    setVisible(blocks: readonly TranslationInput[]) {
      visible = new Set(blocks.map((block) => block.id));
    },
    hasPending(id: string) {
      return pending.has(id);
    },
    add(blocks: readonly T[]) {
      if (disposed) return;
      const fresh: Pending[] = [];
      for (const block of blocks) {
        if (pending.has(block.id) || !block.text.trim()) continue;
        const owner = { block, received: 0 };
        pending.set(block.id, owner);
        fresh.push(owner);
      }
      if (!fresh.length) return;
      if (cache) void lookup(cache, fresh);
      else enqueue(fresh);
    },
    pause() {
      paused = true;
      // Keep all fragments of a started paragraph.
      for (const [id, owner] of pending)
        if (!owner.translations) pending.delete(id);
      queue = queue.filter((batch) =>
        batch.parts.some(({ owner }) => live(owner))
      );
    },
    resume() {
      paused = false;
      pump();
    },
    async flush() {
      await Promise.all(writes);
    },
    dispose() {
      disposed = true;
      for (const timer of retries.keys()) clearTimeout(timer);
      retries.clear();
      for (const controller of active) controller.abort();
      const ids = Array.from(pending.keys());
      queue = [];
      pending.clear();
      return ids;
    },
  };
}
