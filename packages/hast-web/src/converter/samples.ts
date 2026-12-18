import { SnapshotDocument } from '@hamsterbase-modules/snapshot-parser';
import type { MessageKey } from '../i18n/messages';
import type { SnapshotInputData } from './parseSnapshotInput';

export type SampleSnapshotId = 'x-thread' | 'reddit' | 'x-article';

export interface SampleSnapshot {
  readonly id: SampleSnapshotId;
  readonly fileName: string;
  readonly assetPath: string;
  readonly format: 'html' | 'mhtml';
  readonly titleKey: MessageKey;
  readonly descriptionKey: MessageKey;
}

export const SAMPLE_SNAPSHOTS: readonly SampleSnapshot[] = [
  {
    id: 'x-thread',
    fileName: 'x-thread.html',
    assetPath: '/examples/x-thread.html',
    format: 'html',
    titleKey: 'input.sample.xThread',
    descriptionKey: 'input.sample.xThreadDesc',
  },
  {
    id: 'reddit',
    fileName: 'reddit-discussion.html',
    assetPath: '/examples/reddit-discussion.html',
    format: 'html',
    titleKey: 'input.sample.reddit',
    descriptionKey: 'input.sample.redditDesc',
  },
  {
    id: 'x-article',
    fileName: 'x-article.html',
    assetPath: '/examples/x-article.html',
    format: 'html',
    titleKey: 'input.sample.xArticle',
    descriptionKey: 'input.sample.xArticleDesc',
  },
];

const sampleCache = new Map<SampleSnapshotId, Promise<SnapshotInputData>>();

export function loadSampleSnapshot(sample: SampleSnapshot): Promise<SnapshotInputData> {
  const cached = sampleCache.get(sample.id);
  if (cached) return cached;

  const task = (async (): Promise<SnapshotInputData> => {
    const response = await fetch(sample.assetPath);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const buffer = await response.arrayBuffer();
    const snapshot = SnapshotDocument.from(buffer, { format: sample.format });
    return {
      html: snapshot.toHtml(),
      sourceUrl: snapshot.sourceUrl,
      fileName: sample.fileName,
      documentTitle: snapshot.document.title.trim() || undefined,
    };
  })().catch((error) => {
    sampleCache.delete(sample.id);
    throw error;
  });

  sampleCache.set(sample.id, task);
  return task;
}
