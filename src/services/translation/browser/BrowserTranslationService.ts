import { Disposable } from '@hamsterbase/foundation/lifecycle';
import { z } from 'zod';
import { Emitter } from '@hamsterbase/foundation/event';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import {
  defaultTranslationConfig,
  type TranslationSettingsUpdate,
} from '@/base/webpage-translation/translationConfig';
import {
  ReaderTranslation,
  type CachedBlocks,
  type ArticleTranslationCache,
} from '@/base/webpage-translation/readerTranslation';
import {
  ILocalCacheService,
  type LocalCacheService,
} from '@/platform/local-cache/common/localCacheService';
import {
  ISynapseService,
  type SynapseService,
  type SynapseSession,
} from '@/services/synapse/common/synapseService';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import type { TranslationService } from '../common/translationService';
import { requestTranslations } from './translationProvider';

const cachedBlock = z.object({
  text: z.string().min(1),
  model: z.string(),
  translatedAt: z.number(),
});

function readCachedBlocks(value: unknown): CachedBlocks {
  const blocks: CachedBlocks = {};
  if (!value || typeof value !== 'object') return blocks;
  for (const [id, entry] of Object.entries(value)) {
    if (!/^[a-f0-9]{64}$/.test(id)) continue;
    const parsed = cachedBlock.safeParse(entry);
    if (parsed.success) blocks[id] = parsed.data;
  }
  return blocks;
}

export class BrowserTranslationService extends Disposable implements TranslationService {
  declare readonly _serviceBrand: undefined;
  private readonly change = this._register(new Emitter<void>());
  readonly onDidChange = this.change.event;
  config = defaultTranslationConfig();
  ready = false;
  error?: string;
  private session?: SynapseSession;
  private tail = Promise.resolve();

  constructor(
    @ILocalCacheService private readonly cache: LocalCacheService,
    @ISynapseService synapse: SynapseService,
    @ILibraryService private readonly library: LibraryService,
    @IWebpageService webpages: WebpageService,
  ) {
    super();
    const bind = () => {
      const session = library.getState().phase === 'ready' ? synapse.getSession() : undefined;
      if (session === this.session) return;
      this.session = session;
      this.config = defaultTranslationConfig();
      this.ready = false;
      this.error = undefined;
      this.change.fire();
      this.refresh();
    };
    this._register(library.onDidChange(bind));
    this._register(webpages.onDidSync(() => this.refresh()));
    bind();
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const job = this.tail.then(operation);
    this.tail = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }

  private refresh() {
    const session = this.session;
    if (!session) return;
    void this.enqueue(async () => {
      const config = await session.webpages.readTranslationConfig();
      if (session !== this.session) return;
      if (this.ready && !this.error && JSON.stringify(this.config) === JSON.stringify(config))
        return;
      this.config = config;
      this.ready = true;
      this.error = undefined;
      this.change.fire();
    }).catch((error) => {
      if (session !== this.session) return;
      this.error = errorMessage(error);
      this.change.fire();
    });
  }

  save(update: TranslationSettingsUpdate) {
    const session = this.session;
    return this.enqueue(async () => {
      if (!session || session !== this.session || !this.ready)
        throw new Error(localize('error.synapseLibraryNotOpen'));
      const saved = await session.webpages.saveTranslationConfig(update);
      if (session !== this.session) return;
      this.config = saved;
      this.change.fire();
      void session.webpages.sync({ kind: 'global' }).catch((error) => {
        if (session === this.session)
          this.library.updateSyncState({ status: 'error', error: errorMessage(error) });
      });
    });
  }

  whenLocalWritesFinish() {
    return this.tail;
  }

  private space() {
    return { scope: this.session?.libraryScope ?? '', namespace: 'translation', schemaVersion: 1 };
  }

  private articleCache(id: string): ArticleTranslationCache {
    const space = this.space();
    return {
      read: async (target) => readCachedBlocks(await this.cache.get(space, id + ':' + target)),
      merge: (target, delta) =>
        this.cache.update<CachedBlocks>(space, id + ':' + target, (current) => ({
          ...current,
          ...delta,
        })),
      clear: () => this.cache.deleteByPrefix(space, id + ':'),
    };
  }

  createReader(changed: () => void) {
    return new ReaderTranslation({
      changed,
      config: () => this.config,
      cache: (id) => this.articleCache(id),
      translate: requestTranslations,
    });
  }

  estimateCache() {
    return this.cache.estimateBytes(this.space().scope, 'translation');
  }
  clearCache() {
    return this.cache.clearNamespace(this.space());
  }
}
