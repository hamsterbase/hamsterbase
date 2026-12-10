import { createHash } from 'node:crypto';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import pMap from 'p-map';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import type { WebpageSnapshotFormat } from '@/core/documentModels';
import {
  collectHamsterbaseTags,
  extractLegacyBookmarkUrl,
  isSha256Hex,
  mapHamsterbaseHighlights,
  normalizeHamsterbaseTimestamp,
  parseHamsterbaseExt,
  type HamsterbaseHighlight,
} from '@/core/hamsterbaseApi';
import {
  MAX_VISIBLE_LEGACY_FOLDER_FAILURES,
  type LegacyFolderImportFailure,
  type LegacyFolderImportState,
} from '@/core/legacyFolderImport';
import { mediaTypeForExtension } from '@/core/snapshotFileName';
import { parseHttpUrl } from '@/core/webpageUrl';
import type { FolderLibrary } from '@/services/synapse/common/FolderLibrary';
import { extractDocumentMetadata } from './importInboxWebpage';

const gunzipAsync = promisify(gunzip);

const SCAN_CONCURRENCY = 16;
const IMPORT_CONCURRENCY = 6;
const PROGRESS_THROTTLE_MS = 120;

interface CrdtEncodedValue {
  readonly type?: number;
  readonly value?: unknown;
  readonly structureCtorId?: string;
  readonly structureName?: string;
}

interface CrdtOp {
  readonly id?: readonly [string, number];
  readonly removeId?: readonly [string, number];
  readonly key?: string;
  readonly value?: CrdtEncodedValue;
  readonly type?: string;
  readonly delete?: boolean;
  readonly structureCtorId?: string;
  readonly structureName?: string;
  readonly time?: number;
}

interface LegacyWebsiteRecord {
  readonly id: string;
  readonly snapshotId: string;
  readonly title?: string;
  readonly link?: string;
  readonly ext?: string;
  readonly size?: number;
  readonly liked: boolean;
  readonly read: boolean;
  readonly bookmark: boolean;
  readonly deleted: boolean;
  readonly createTime?: number;
  readonly firstAddTime?: number;
  readonly labels: readonly string[];
  readonly highlights: readonly HamsterbaseHighlight[];
}

interface LegacyWorkspacePaths {
  readonly websitesDir: string;
  readonly objectsDir: string;
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

export async function resolveLegacyHamsterbaseRoot(
  selectedDir: string,
): Promise<LegacyWorkspacePaths> {
  let root: string;
  try {
    root = await realpath(selectedDir);
  } catch (cause) {
    throw new Error(localize('legacyFolderImport.invalidFolder'), { cause });
  }
  const candidates = [path.join(root, 'workspace'), root];
  for (const base of candidates) {
    const websitesDir = path.join(base, 'data', 'websites');
    const objectsDir = path.join(base, 'objects');
    if ((await isDirectory(websitesDir)) && (await isDirectory(objectsDir))) {
      return { websitesDir, objectsDir };
    }
  }
  throw new Error(localize('legacyFolderImport.invalidFolder'));
}

function decodeCrdtValue(raw: CrdtEncodedValue | undefined): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  switch (raw.type) {
    case 0:
      return String(raw.value ?? '');
    case 1: {
      const num = Number(raw.value);
      return Number.isFinite(num) ? num : undefined;
    }
    case 3:
      return Boolean(raw.value);
    case 7:
      return typeof raw.structureName === 'string' ? { ref: raw.structureName } : undefined;
    default:
      return raw.value;
  }
}

function crdtOpKey(id: readonly [string, number] | undefined): string {
  return Array.isArray(id) ? `${id[0]}:${id[1]}` : '';
}

// 与旧版 crdt-doc Clock.compare 保持一致：先比较 Lamport 逻辑计数，再按 actorId 字典序决胜。
function compareLww(a: CrdtOp, b: CrdtOp): number {
  const seqA = Array.isArray(a.id) ? Number(a.id[1] ?? 0) : 0;
  const seqB = Array.isArray(b.id) ? Number(b.id[1] ?? 0) : 0;
  if (seqA !== seqB) return seqA - seqB;
  const actA = Array.isArray(a.id) ? String(a.id[0] ?? '') : '';
  const actB = Array.isArray(b.id) ? String(b.id[0] ?? '') : '';
  if (actA === actB) return 0;
  return actA > actB ? 1 : -1;
}

async function parseLegacyWebsiteDir(
  idDir: string,
  fallbackId: string,
): Promise<LegacyWebsiteRecord | undefined> {
  const entries = await readdir(idDir, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile() && !entry.name.startsWith('.'));
  if (files.length === 0) return undefined;

  const allOps: CrdtOp[] = [];
  for (const file of files) {
    const raw = await readFile(path.join(idDir, file.name), 'utf8');
    const lines = raw.trim().split(/\r?\n/);
    const encodedOps = lines[4];
    if (!encodedOps) continue;
    const jsonBytes = await gunzipAsync(Buffer.from(encodedOps, 'base64'));
    const parsed = JSON.parse(jsonBytes.toString('utf8')) as unknown;
    if (Array.isArray(parsed)) {
      for (const op of parsed) {
        if (op && typeof op === 'object') allOps.push(op as CrdtOp);
      }
    }
  }
  if (allOps.length === 0) return undefined;

  allOps.sort(compareLww);

  const maps = new Map<string, Map<string, unknown>>();
  const arrays = new Map<
    string,
    {
      readonly inserts: Map<string, { readonly op: CrdtOp; readonly val: unknown }>;
      readonly removed: Set<string>;
    }
  >();

  for (const op of allOps) {
    if (!op.structureName || op.delete) continue;
    if (op.structureCtorId === 'CRDTMap' && typeof op.key === 'string') {
      let map = maps.get(op.structureName);
      if (!map) {
        map = new Map();
        maps.set(op.structureName, map);
      }
      if (op.type === '0') {
        map.set(op.key, decodeCrdtValue(op.value));
      } else if (op.type === '1') {
        map.delete(op.key);
      }
    } else if (op.structureCtorId === 'CRDTArray') {
      let arr = arrays.get(op.structureName);
      if (!arr) {
        arr = { inserts: new Map(), removed: new Set() };
        arrays.set(op.structureName, arr);
      }
      if (op.type === '0') {
        const key = crdtOpKey(op.id);
        if (key) arr.inserts.set(key, { op, val: decodeCrdtValue(op.value) });
      } else if (op.type === '1' && op.removeId) {
        const key = crdtOpKey(op.removeId);
        if (key) arr.removed.add(key);
      }
    }
  }

  const websiteMap = maps.get('website');
  if (!websiteMap) return undefined;
  const field = (key: string) => websiteMap.get(key);

  let snapshotOverrideId: string | undefined;
  let snapshotOverrideExt: string | undefined;
  const rawSnapshotConfig = maps.get('webpage')?.get('snapshot');
  if (typeof rawSnapshotConfig === 'string' && rawSnapshotConfig.trim()) {
    try {
      const parsed = JSON.parse(rawSnapshotConfig) as {
        readonly snapshotId?: unknown;
        readonly ext?: unknown;
      };
      if (typeof parsed.snapshotId === 'string' && parsed.snapshotId.trim()) {
        snapshotOverrideId = parsed.snapshotId.trim();
      }
      if (typeof parsed.ext === 'string' && parsed.ext.trim()) {
        snapshotOverrideExt = parsed.ext.trim();
      }
    } catch {
      // 忽略无法解析的快照覆盖配置，回退到 website 默认字段。
    }
  }

  const labels: string[] = [];
  const labelsArray = arrays.get('webpage.labels');
  if (labelsArray) {
    for (const [key, { val }] of labelsArray.inserts) {
      if (!labelsArray.removed.has(key) && typeof val === 'string') {
        labels.push(val);
      }
    }
  }

  const highlights: HamsterbaseHighlight[] = [];
  const highlightArray = arrays.get('highlight');
  if (highlightArray) {
    for (const [key, { op, val }] of highlightArray.inserts) {
      if (highlightArray.removed.has(key)) continue;
      if (!val || typeof val !== 'object' || !('ref' in val)) continue;
      const ref = (val as { readonly ref: string }).ref;
      const highlightMap = maps.get(ref);
      if (!highlightMap) continue;
      const hField = (hk: string) => highlightMap.get(hk);
      let marker: HamsterbaseHighlight['marker'];
      const rawMarker = hField('marker');
      if (typeof rawMarker === 'string') {
        try {
          marker = JSON.parse(rawMarker) as HamsterbaseHighlight['marker'];
        } catch {
          marker = undefined;
        }
      }
      highlights.push({
        highlightId: ref,
        type: typeof hField('type') === 'number' ? (hField('type') as number) : undefined,
        marker,
        text: typeof hField('text') === 'string' ? (hField('text') as string) : undefined,
        note: typeof hField('note') === 'string' ? (hField('note') as string) : undefined,
        color: typeof hField('color') === 'string' ? (hField('color') as string) : undefined,
        editTime:
          typeof hField('editTime') === 'number' ? (hField('editTime') as number) : undefined,
        createTime:
          typeof hField('createTime') === 'number' ? (hField('createTime') as number) : op.time,
      });
    }
  }

  const rawId = field('id');
  const id = typeof rawId === 'string' && rawId.trim() ? rawId.trim() : fallbackId;
  const baseExt = typeof field('ext') === 'string' ? (field('ext') as string) : undefined;
  return {
    id,
    snapshotId: snapshotOverrideId ?? id,
    title: typeof field('title') === 'string' ? (field('title') as string) : undefined,
    link: typeof field('link') === 'string' ? (field('link') as string) : undefined,
    ext: snapshotOverrideExt ?? baseExt,
    size: typeof field('size') === 'number' ? (field('size') as number) : undefined,
    liked: Boolean(field('liked')),
    read: Boolean(field('read')),
    bookmark: Boolean(field('bookmark')),
    deleted: Boolean(field('deleted')),
    createTime:
      typeof field('createTime') === 'number' ? (field('createTime') as number) : undefined,
    firstAddTime:
      typeof field('firstAddTime') === 'number' ? (field('firstAddTime') as number) : undefined,
    labels,
    highlights,
  };
}

function parseTarSize(header: Uint8Array): number {
  const first = header[124] ?? 0;
  if ((first & 0x80) !== 0) {
    let size = 0;
    for (let index = 125; index < 136; index += 1) {
      size = size * 256 + (header[index] ?? 0);
    }
    return size;
  }
  const text = Buffer.from(header.subarray(124, 136)).toString('ascii').replace(/\0.*$/, '').trim();
  if (!text) return 0;
  const parsed = Number.parseInt(text, 8);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function isZeroTarBlock(block: Uint8Array): boolean {
  for (let index = 0; index < block.byteLength; index += 1) {
    if (block[index] !== 0) return false;
  }
  return true;
}

function extractFirstTarFile(tarBytes: Uint8Array): Uint8Array<ArrayBuffer> {
  let offset = 0;
  let paxSize: number | undefined;
  while (offset + 512 <= tarBytes.byteLength) {
    const header = tarBytes.subarray(offset, offset + 512);
    if (isZeroTarBlock(header)) break;
    const typeFlag = header[156] ?? 0;
    const headerSize = parseTarSize(header);
    const isRegular = typeFlag === 0 || typeFlag === 48;
    const size = isRegular && paxSize !== undefined ? paxSize : headerSize;
    offset += 512;
    const dataEnd = offset + size;
    if (dataEnd > tarBytes.byteLength) {
      throw new Error(localize('hamsterbaseImport.invalidContent'));
    }
    if (typeFlag === 120) {
      const paxText = Buffer.from(tarBytes.subarray(offset, dataEnd)).toString('utf8');
      const match = /\bsize=(\d+)\n/.exec(paxText);
      if (match?.[1]) {
        const parsed = Number(match[1]);
        if (Number.isSafeInteger(parsed) && parsed >= 0) paxSize = parsed;
      }
    } else if (isRegular) {
      if (size === 0) throw new Error(localize('hamsterbaseImport.invalidContent'));
      const output = new Uint8Array(new ArrayBuffer(size));
      output.set(tarBytes.subarray(offset, dataEnd));
      return output;
    } else {
      paxSize = undefined;
    }
    offset += Math.ceil(size / 512) * 512;
  }
  throw new Error(localize('hamsterbaseImport.invalidContent'));
}

async function readLegacyObjectBytes(
  objectsDir: string,
  id: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (id.length < 3 || id.includes('/') || id.includes('\\') || id.includes('..')) {
    throw new Error(localize('hamsterbaseImport.invalidContent'));
  }
  const objectPath = path.join(objectsDir, id.slice(0, 2), id.slice(2));
  let raw: Buffer;
  try {
    raw = await readFile(objectPath);
  } catch (cause) {
    throw new Error(localize('hamsterbaseImport.invalidContent'), { cause });
  }
  if (raw.byteLength === 0) {
    throw new Error(localize('hamsterbaseImport.invalidContent'));
  }
  if (raw.byteLength >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    const tar = await gunzipAsync(raw);
    return extractFirstTarFile(tar);
  }
  const output = new Uint8Array(new ArrayBuffer(raw.byteLength));
  output.set(raw);
  return output;
}

export async function runLegacyHamsterbaseFolderImport(
  library: FolderLibrary,
  folderPath: string,
  signal: AbortSignal,
  onProgress: (state: LegacyFolderImportState) => void,
): Promise<LegacyFolderImportState> {
  let state: LegacyFolderImportState = {
    phase: 'scanning',
    folder: folderPath,
    total: 0,
    processed: 0,
    imported: 0,
    skipped: 0,
    failedCount: 0,
    failedItems: [],
  };
  let lastEmitAt = 0;
  const emit = (force = false) => {
    const now = performance.now();
    if (!force && now - lastEmitAt < PROGRESS_THROTTLE_MS) return;
    lastEmitAt = now;
    onProgress(state);
  };
  emit(true);

  const failedItems: LegacyFolderImportFailure[] = [];
  let failedCount = 0;
  let imported = 0;
  let skipped = 0;
  let processed = 0;
  let firstImportedFormat: WebpageSnapshotFormat | 'bookmark' | undefined;
  let currentTitle: string | undefined;

  const recordFailure = (id: string, title: string, reason: string) => {
    failedCount += 1;
    if (failedItems.length < MAX_VISIBLE_LEGACY_FOLDER_FAILURES) {
      failedItems.push({ id, title, error: reason });
    }
  };

  const syncProgress = (phase: LegacyFolderImportState['phase'], total: number, error?: string) => {
    state = {
      phase,
      folder: folderPath,
      total,
      processed,
      imported,
      skipped,
      failedCount,
      failedItems: [...failedItems],
      currentTitle: phase === 'importing' ? currentTitle : undefined,
      error,
      firstImportedFormat,
    };
  };

  const importer = library.createBatchImporter();

  try {
    const { websitesDir, objectsDir } = await resolveLegacyHamsterbaseRoot(folderPath);
    if (signal.aborted) {
      syncProgress('stopped', 0);
      emit(true);
      return state;
    }

    const [existingAssetIds, prefixEntries] = await Promise.all([
      importer.existingAssetIds(),
      readdir(websitesDir, { withFileTypes: true }),
    ]);
    const websiteDirs: Array<{ readonly dir: string; readonly fallbackId: string }> = [];
    for (const prefixEntry of prefixEntries) {
      if (!prefixEntry.isDirectory() || prefixEntry.name.startsWith('.')) continue;
      const prefixPath = path.join(websitesDir, prefixEntry.name);
      const itemEntries = await readdir(prefixPath, { withFileTypes: true });
      for (const itemEntry of itemEntries) {
        if (!itemEntry.isDirectory() || itemEntry.name.startsWith('.')) continue;
        websiteDirs.push({
          dir: path.join(prefixPath, itemEntry.name),
          fallbackId: prefixEntry.name + itemEntry.name,
        });
      }
    }

    if (signal.aborted) {
      syncProgress('stopped', 0);
      emit(true);
      return state;
    }

    const parsedRecords: LegacyWebsiteRecord[] = [];
    const seenIds = new Set<string>();
    await pMap(
      websiteDirs,
      async ({ dir, fallbackId }) => {
        if (signal.aborted) return;
        try {
          const record = await parseLegacyWebsiteDir(dir, fallbackId);
          if (!record || record.deleted) return;
          if (seenIds.has(record.id)) return;
          seenIds.add(record.id);
          parsedRecords.push(record);
        } catch (cause) {
          recordFailure(fallbackId, fallbackId, errorMessage(cause));
        }
      },
      { concurrency: SCAN_CONCURRENCY },
    );

    if (signal.aborted) {
      syncProgress('stopped', 0);
      emit(true);
      return state;
    }

    // oxlint-disable-next-line unicorn/no-array-sort -- tsconfig 目标为 ES2022。
    parsedRecords.sort(
      (a, b) => (a.firstAddTime ?? 0) - (b.firstAddTime ?? 0) || a.id.localeCompare(b.id),
    );

    const total = parsedRecords.length + failedCount;
    processed = failedCount;
    syncProgress('importing', total);
    emit(true);

    const claimedAssetIds = new Set<string>(existingAssetIds);
    let cursor = 0;

    const worker = async () => {
      while (!signal.aborted) {
        const index = cursor;
        if (index >= parsedRecords.length) return;
        cursor += 1;
        const item = parsedRecords[index]!;
        const displayTitle = item.title?.trim() || item.link?.trim() || item.id;
        currentTitle = displayTitle;
        syncProgress('importing', total);
        emit();

        let reservedHash: string | undefined;
        try {
          const normalizedHashId = isSha256Hex(item.snapshotId)
            ? item.snapshotId.toLowerCase()
            : undefined;
          if (normalizedHashId && claimedAssetIds.has(normalizedHashId)) {
            skipped += 1;
            processed += 1;
            syncProgress('importing', total);
            emit();
            continue;
          }

          const format = parseHamsterbaseExt(item.ext);
          if (!format) {
            throw new Error(
              localize('hamsterbaseImport.unsupportedFormat', { ext: item.ext || '?' }),
            );
          }

          const bytes = await readLegacyObjectBytes(objectsDir, item.snapshotId);
          if (signal.aborted) return;

          const contentId = createHash('sha256').update(bytes).digest('hex');
          if (normalizedHashId && contentId !== normalizedHashId) {
            throw new Error(localize('hamsterbaseImport.contentMismatch'));
          }
          if (claimedAssetIds.has(contentId)) {
            skipped += 1;
            processed += 1;
            syncProgress('importing', total);
            emit();
            continue;
          }
          claimedAssetIds.add(contentId);
          reservedHash = contentId;

          const fileName = `${item.snapshotId}.${format}`;
          const mediaType = mediaTypeForExtension(format);
          const bookmarkCandidateUrl =
            format === 'html' ? extractLegacyBookmarkUrl(bytes) : undefined;
          const rawTitle = item.title?.trim() || '';
          const rawLink = item.link?.trim() || '';
          const rawCreateTime = normalizeHamsterbaseTimestamp(item.createTime);
          const rawFirstAddTime = normalizeHamsterbaseTimestamp(item.firstAddTime);

          const needsMetadataFallback =
            !rawTitle || !rawLink || (!rawCreateTime && !rawFirstAddTime);
          let parsedMetadata: ReturnType<typeof extractDocumentMetadata> | undefined;
          if (needsMetadataFallback) {
            try {
              parsedMetadata = extractDocumentMetadata(
                fileName,
                bytes,
                rawLink || bookmarkCandidateUrl,
              );
            } catch {
              parsedMetadata = undefined;
            }
          }

          const createdAt =
            rawCreateTime ??
            rawFirstAddTime ??
            normalizeHamsterbaseTimestamp(parsedMetadata?.createdAt) ??
            Date.now();
          const url = rawLink || parsedMetadata?.url?.trim() || bookmarkCandidateUrl || '';
          const parsedTitle = parsedMetadata?.title?.trim();
          const fallbackParsedTitle =
            parsedTitle && parsedTitle !== item.snapshotId ? parsedTitle : undefined;
          const title = rawTitle || fallbackParsedTitle || url || displayTitle;
          const legacyBookmarkUrl =
            item.bookmark || bookmarkCandidateUrl
              ? parseHttpUrl(url || bookmarkCandidateUrl || '')
              : undefined;
          const tags = collectHamsterbaseTags(item.labels);
          const annotations = mapHamsterbaseHighlights(item.highlights, createdAt);

          if (legacyBookmarkUrl) {
            await importer.saveUrl({
              url: legacyBookmarkUrl,
              title: title.trim() || new URL(legacyBookmarkUrl).hostname,
              createdAt,
              isFavorite: item.liked,
              isRead: item.read,
              tags,
              annotations,
              importContentId: contentId,
            });
            firstImportedFormat ??= 'bookmark';
          } else {
            await importer.saveWebpage(
              {
                title,
                url,
                createdAt,
                fileType: format,
                size: bytes.byteLength,
                isFavorite: item.liked,
                isRead: item.read,
                tags,
                annotations,
              },
              bytes,
              fileName,
              mediaType,
            );
            firstImportedFormat ??= format;
          }

          imported += 1;
        } catch (cause) {
          if (reservedHash && !existingAssetIds.has(reservedHash)) {
            claimedAssetIds.delete(reservedHash);
          }
          if (signal.aborted) return;
          recordFailure(item.id, displayTitle, errorMessage(cause));
        }

        processed += 1;
        syncProgress('importing', total);
        emit();
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(IMPORT_CONCURRENCY, Math.max(1, parsedRecords.length)) }, () =>
        worker(),
      ),
    );

    const abortedBeforeFlush = signal.aborted;
    if (!abortedBeforeFlush && imported > 0) {
      syncProgress('saving', total);
      emit(true);
    }

    try {
      await importer.flush();
    } catch (cause) {
      syncProgress(
        'error',
        total,
        localize('legacyFolderImport.saveFailed', { reason: errorMessage(cause) }),
      );
      return state;
    }

    if (abortedBeforeFlush) {
      syncProgress('stopped', total);
    } else if (failedCount > 0) {
      if (imported === 0 && skipped === 0) {
        syncProgress(
          'error',
          total,
          localize('hamsterbaseImport.allFailed', { count: failedCount }),
        );
      } else {
        syncProgress('partial', total);
      }
    } else {
      syncProgress('done', total);
    }
  } catch (cause) {
    if (signal.aborted) {
      syncProgress('stopped', state.total);
    } else {
      syncProgress('error', state.total, errorMessage(cause));
    }
  } finally {
    emit(true);
  }

  return state;
}
