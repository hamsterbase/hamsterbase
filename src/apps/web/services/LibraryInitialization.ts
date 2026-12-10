import type {
  CreateGoogleDriveLibraryRequest,
  CreateLibraryRequest,
  GoogleDriveLibraryConfiguration,
  LibraryConfiguration,
  RestoreGoogleDriveLibraryRequest,
  RestoreLibraryRequest,
  S3LibraryConfiguration,
  WebLibraryConfigurationStore,
} from './libraryConfiguration';
import { localize } from '@/base/locales/nls';
import { hasOwn } from '@/base/utils/hasOwn';
import { generateGoogleDriveRootId, isValidGoogleDriveRootId } from '@/core/googleDriveFormSchema';
import { generateRecoveryPhrase } from '@/core/recoveryPhrase';
import {
  formatGoogleDriveDisplayName,
  SNAPSHOT_GZIP_MEDIA_TYPES,
  type S3StorageConnection,
} from '@/core/storageConnection';
import type { GoogleDriveRemoteLibrarySummary, GoogleDriveTokens } from '@/core/googleDrive';
import {
  createBrowserGoogleDriveTokenProvider,
  deleteGoogleDriveTokens,
  readGoogleDriveTokens,
  writeGoogleDriveTokens,
} from './googleDriveTokenStore';
import {
  createGoogleDriveRemote,
  findGoogleDriveLibraryManifest,
  listGoogleDriveLibraryManifests,
  saveGoogleDriveLibraryManifest,
  updateGoogleDriveLibraryManifestName,
} from '@/services/synapse/common/createGoogleDriveRemote';
import { createStaticGoogleDriveTokenProvider } from '@/services/synapse/common/googleDriveOAuth';
import { createS3Remote } from '@/services/synapse/common/createS3Remote';
import {
  createLibrary,
  deriveLibraryScope,
  probeObjectStorage,
  verifyLibrary,
} from '@hamsterbase-vendor/synapse';
import { createMemoryLocalBackend } from '@hamsterbase-vendor/synapse/providers/local-backend/memory';

export const LIBRARY_CONFIGURATION_STORAGE_KEY = 'hamsterbase.configuration.v1';
export const GOOGLE_DRIVE_LIBRARIES_STORAGE_KEY = 'hamsterbase.google-drive.libraries.v1';
export const CURRENT_LIBRARY_STORAGE_KEY = 'hamsterbase.configuration.current-library-id.v1';

/** localStorage 中的原始 JSON，保存时保留顶层未知字段和未被覆盖的资料库条目。 */
interface StoredPayload<Entry> {
  libraries: Record<string, Entry>;
  [key: string]: unknown;
}

/**
 * 初始化阶段唯一的 Library 配置入口。
 *
 * 这个 class 无实例状态、不依赖 service；S3 配置直接存入 `hamsterbase.configuration.v1`，
 * Google Drive 配置存入独立存储键 `hamsterbase.google-drive.libraries.v1`，保证旧版网页重新保存
 * S3 连接时不会覆盖或丢失扩展存储条目。正式 Library 的加载由页面 reload 后的 main.tsx 负责。
 */
export class LibraryInitialization implements WebLibraryConfigurationStore {
  async list(): Promise<readonly LibraryConfiguration[]> {
    const libraries: LibraryConfiguration[] = [
      ...Object.values(readS3Stored().libraries),
      ...Object.values(readGoogleDriveStored().libraries),
    ];
    // oxlint-disable-next-line unicorn/no-array-sort -- 当前产品编译目标不包含 Array#toSorted。
    return libraries.sort((left, right) => right.createdAt - left.createdAt);
  }

  /**
   * 校验存储可读写并生成新的恢复短语，不写入远端 Library 或本地配置。
   * 用户确认备份前刷新或离开，不会留下无法打开的 Library。
   */
  async prepare(storage: S3StorageConnection): Promise<string> {
    await probeObjectStorage(createS3Remote(storage));
    return generateRecoveryPhrase();
  }

  /** 用户确认备份后，用同一恢复短语创建远端 Library 并保存本地配置。 */
  async create(request: CreateLibraryRequest): Promise<S3LibraryConfiguration> {
    const { recoveryPhrase, storage } = request;
    const remote = createS3Remote(storage);
    const local = createMemoryLocalBackend();
    try {
      await createLibrary({
        providers: { local, remote },
        gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
        recoveryPhrase,
      });
    } catch (error) {
      // 写入失败不能证明 marker 未提交；短语为本次随机生成，marker 已可读即为上次请求所建。
      const created = await verifyLibrary({ remote, recoveryPhrase }).then(
        () => true,
        () => false,
      );
      if (!created) throw error;
    } finally {
      await local.dispose();
    }
    const libraryScope = await deriveLibraryScope(recoveryPhrase);
    const configuration: S3LibraryConfiguration = {
      libraryId: localLibraryId(libraryScope),
      libraryScope,
      name: request.name,
      createdAt: request.createdAt ?? Date.now(),
      storage,
      recoveryPhrase,
    };
    return saveS3Configuration(configuration);
  }

  async restore(request: RestoreLibraryRequest): Promise<S3LibraryConfiguration> {
    const { recoveryPhrase, storage } = request;
    const libraryScope = await deriveLibraryScope(recoveryPhrase);
    const libraryId = localLibraryId(libraryScope);
    assertLibraryNotRegistered(libraryId);
    await verifyLibrary({ remote: createS3Remote(storage), recoveryPhrase });
    const configuration: S3LibraryConfiguration = {
      libraryId,
      libraryScope,
      name: request.name,
      createdAt: Date.now(),
      storage,
      recoveryPhrase,
    };
    return saveS3Configuration(configuration);
  }

  async createGoogleDrive(
    request: CreateGoogleDriveLibraryRequest,
  ): Promise<GoogleDriveLibraryConfiguration> {
    const name = request.name.trim();
    if (!name) throw new Error(localize('folder.error.invalidName'));
    const rootId = request.rootId?.trim() || generateGoogleDriveRootId();
    if (!isValidGoogleDriveRootId(rootId)) {
      throw new Error(localize('googleDrive.invalidRootId'));
    }

    let latestTokens = request.tokens;
    const tokenProvider = createStaticGoogleDriveTokenProvider(request.tokens, {
      onTokensUpdated: (updated) => {
        latestTokens = updated;
      },
    });

    const existing = await findGoogleDriveLibraryManifest(rootId, tokenProvider);
    if (existing) {
      throw new Error(localize('googleDrive.libraryAlreadyExistsRemote', { rootId }));
    }

    const remote = createGoogleDriveRemote(rootId, tokenProvider);
    await probeObjectStorage(remote);

    const recoveryPhrase = generateRecoveryPhrase();
    const local = createMemoryLocalBackend();
    try {
      await createLibrary({
        providers: { local, remote },
        gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
        recoveryPhrase,
      });
    } catch (error) {
      const created = await verifyLibrary({ remote, recoveryPhrase }).then(
        () => true,
        () => false,
      );
      if (!created) throw error;
    } finally {
      await local.dispose();
    }

    const createdAt = request.createdAt ?? Date.now();
    await saveGoogleDriveLibraryManifest(
      {
        version: 1,
        id: rootId,
        name,
        createdAt,
        recoveryPhrase,
      },
      tokenProvider,
    );

    const libraryScope = await deriveLibraryScope(recoveryPhrase);
    writeGoogleDriveTokens(libraryScope, latestTokens);

    const config = {
      rootId,
      ...(latestTokens.email ? { email: latestTokens.email } : {}),
    };
    const configuration: GoogleDriveLibraryConfiguration = {
      libraryId: localLibraryId(libraryScope),
      libraryScope,
      name,
      createdAt,
      storage: {
        kind: 'google-drive',
        displayName: formatGoogleDriveDisplayName(config),
        config,
      },
      recoveryPhrase,
    };
    return saveGoogleDriveConfiguration(configuration);
  }

  async listGoogleDriveLibraries(
    tokens: GoogleDriveTokens,
  ): Promise<readonly GoogleDriveRemoteLibrarySummary[]> {
    const tokenProvider = createStaticGoogleDriveTokenProvider(tokens);
    const manifests = await listGoogleDriveLibraryManifests(tokenProvider);
    const s3Stored = readS3Stored();
    const gdStored = readGoogleDriveStored();
    const summaries: GoogleDriveRemoteLibrarySummary[] = [];
    for (const manifest of manifests) {
      const libraryScope = await deriveLibraryScope(manifest.recoveryPhrase);
      const id = localLibraryId(libraryScope);
      summaries.push({
        rootId: manifest.id,
        libraryScope,
        name: manifest.name,
        createdAt: manifest.createdAt,
        alreadyRegistered: hasOwn(s3Stored.libraries, id) || hasOwn(gdStored.libraries, id),
      });
    }
    return summaries;
  }

  async restoreGoogleDrive(
    request: RestoreGoogleDriveLibraryRequest,
  ): Promise<GoogleDriveLibraryConfiguration> {
    const name = request.name.trim();
    if (!name) throw new Error(localize('folder.error.invalidName'));
    const rootId = request.rootId.trim();
    if (!isValidGoogleDriveRootId(rootId)) {
      throw new Error(localize('googleDrive.invalidRootId'));
    }

    let latestTokens = request.tokens;
    const tokenProvider = createStaticGoogleDriveTokenProvider(request.tokens, {
      onTokensUpdated: (updated) => {
        latestTokens = updated;
      },
    });

    const manifest = await findGoogleDriveLibraryManifest(rootId, tokenProvider);
    if (!manifest) {
      throw new Error(localize('googleDrive.libraryMissingRemote', { rootId }));
    }

    const libraryScope = await deriveLibraryScope(manifest.recoveryPhrase);
    const libraryId = localLibraryId(libraryScope);
    assertLibraryNotRegistered(libraryId);

    const remote = createGoogleDriveRemote(rootId, tokenProvider);
    await verifyLibrary({ remote, recoveryPhrase: manifest.recoveryPhrase });

    writeGoogleDriveTokens(libraryScope, latestTokens);

    const config = {
      rootId,
      ...(latestTokens.email ? { email: latestTokens.email } : {}),
    };
    const configuration: GoogleDriveLibraryConfiguration = {
      libraryId,
      libraryScope,
      name,
      createdAt: Date.now(),
      storage: {
        kind: 'google-drive',
        displayName: formatGoogleDriveDisplayName(config),
        config,
      },
      recoveryPhrase: manifest.recoveryPhrase,
    };
    return saveGoogleDriveConfiguration(configuration);
  }

  async rename(targetLibraryId: string, name: string): Promise<LibraryConfiguration> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error(localize('folder.error.invalidName'));
    const s3Stored = readS3Stored();
    const s3Existing = s3Stored.libraries[targetLibraryId];
    if (s3Existing) {
      const updated: S3LibraryConfiguration = {
        ...s3Existing,
        name: trimmed,
      };
      s3Stored.libraries[targetLibraryId] = updated;
      writeS3Stored(s3Stored);
      return updated;
    }

    const gdStored = readGoogleDriveStored();
    const gdExisting = gdStored.libraries[targetLibraryId];
    if (!gdExisting) {
      throw new Error(
        localize('error.libraryConfigurationMissing', { libraryId: targetLibraryId }),
      );
    }
    const updated: GoogleDriveLibraryConfiguration = {
      ...gdExisting,
      name: trimmed,
    };
    gdStored.libraries[targetLibraryId] = updated;
    writeGoogleDriveStored(gdStored);
    if (readGoogleDriveTokens(gdExisting.libraryScope)) {
      const tokenProvider = createBrowserGoogleDriveTokenProvider(gdExisting.libraryScope);
      await updateGoogleDriveLibraryManifestName(
        gdExisting.storage.config.rootId,
        trimmed,
        tokenProvider,
      ).catch(() => undefined);
    }
    return updated;
  }

  async reauthorizeGoogleDrive(
    targetLibraryId: string,
    tokens: GoogleDriveTokens,
  ): Promise<GoogleDriveLibraryConfiguration> {
    const gdStored = readGoogleDriveStored();
    const existing = gdStored.libraries[targetLibraryId];
    if (!existing) {
      throw new Error(
        localize('error.libraryConfigurationMissing', { libraryId: targetLibraryId }),
      );
    }
    let latestTokens = tokens;
    const tokenProvider = createStaticGoogleDriveTokenProvider(tokens, {
      onTokensUpdated: (refreshed) => {
        latestTokens = refreshed;
      },
    });
    const manifest = await findGoogleDriveLibraryManifest(
      existing.storage.config.rootId,
      tokenProvider,
    );
    const manifestScope = manifest ? await deriveLibraryScope(manifest.recoveryPhrase) : undefined;
    if (manifestScope !== existing.libraryScope) {
      throw new Error(localize('googleDrive.reauthorizeAccountMismatch'));
    }
    const latestStored = readGoogleDriveStored();
    const current = latestStored.libraries[targetLibraryId];
    if (!current) {
      throw new Error(
        localize('error.libraryConfigurationMissing', { libraryId: targetLibraryId }),
      );
    }
    writeGoogleDriveTokens(current.libraryScope, latestTokens);
    const nextEmail = latestTokens.email ?? current.storage.config.email;
    const nextConfig = {
      rootId: current.storage.config.rootId,
      ...(nextEmail ? { email: nextEmail } : {}),
    };
    const updated: GoogleDriveLibraryConfiguration = {
      ...current,
      storage: {
        kind: 'google-drive',
        displayName: formatGoogleDriveDisplayName(nextConfig),
        config: nextConfig,
      },
    };
    latestStored.libraries[targetLibraryId] = updated;
    writeGoogleDriveStored(latestStored);
    return updated;
  }

  /**
   * 仅移除当前站点 localStorage 中的资料库登记；同源 IndexedDB 中的本地副本与同步确认记录（Ack）予以保留，
   * 若后续用同一恢复短语接入缺失网页的另一 S3 副本且 Ack 与计数碰巧一致，全量同步会沿用已有确认状态。
   */
  async delete(targetLibraryId: string): Promise<void> {
    const s3Stored = readS3Stored();
    if (hasOwn(s3Stored.libraries, targetLibraryId)) {
      delete s3Stored.libraries[targetLibraryId];
      writeS3Stored(s3Stored);
    }
    const gdStored = readGoogleDriveStored();
    const gdExisting = gdStored.libraries[targetLibraryId];
    if (gdExisting) {
      delete gdStored.libraries[targetLibraryId];
      writeGoogleDriveStored(gdStored);
      deleteGoogleDriveTokens(gdExisting.libraryScope);
    }
    if (localStorage.getItem(CURRENT_LIBRARY_STORAGE_KEY) === targetLibraryId) {
      localStorage.removeItem(CURRENT_LIBRARY_STORAGE_KEY);
    }
  }

  async current(targetLibraryId?: string): Promise<LibraryConfiguration | undefined> {
    const id = targetLibraryId ?? localStorage.getItem(CURRENT_LIBRARY_STORAGE_KEY);
    if (id === null) return undefined;
    const configuration = readS3Stored().libraries[id] ?? readGoogleDriveStored().libraries[id];
    if (targetLibraryId !== undefined) {
      if (!configuration) {
        throw new Error(
          localize('error.libraryConfigurationMissing', { libraryId: targetLibraryId }),
        );
      }
      localStorage.setItem(CURRENT_LIBRARY_STORAGE_KEY, targetLibraryId);
    }
    return configuration;
  }
}

function saveS3Configuration(configuration: S3LibraryConfiguration): S3LibraryConfiguration {
  assertLibraryNotRegistered(configuration.libraryId);
  const stored = readS3Stored();
  stored.libraries[configuration.libraryId] = configuration;
  writeS3Stored(stored);
  localStorage.setItem(CURRENT_LIBRARY_STORAGE_KEY, configuration.libraryId);
  return configuration;
}

function saveGoogleDriveConfiguration(
  configuration: GoogleDriveLibraryConfiguration,
): GoogleDriveLibraryConfiguration {
  assertLibraryNotRegistered(configuration.libraryId);
  const stored = readGoogleDriveStored();
  stored.libraries[configuration.libraryId] = configuration;
  writeGoogleDriveStored(stored);
  localStorage.setItem(CURRENT_LIBRARY_STORAGE_KEY, configuration.libraryId);
  return configuration;
}

function assertLibraryNotRegistered(libraryId: string): void {
  if (
    hasOwn(readS3Stored().libraries, libraryId) ||
    hasOwn(readGoogleDriveStored().libraries, libraryId)
  ) {
    throw new Error(localize('error.libraryAlreadyExists'));
  }
}

function readS3Stored(): StoredPayload<S3LibraryConfiguration> {
  return readStoredFromKey<S3LibraryConfiguration>(LIBRARY_CONFIGURATION_STORAGE_KEY);
}

function writeS3Stored(stored: StoredPayload<S3LibraryConfiguration>): void {
  localStorage.setItem(LIBRARY_CONFIGURATION_STORAGE_KEY, JSON.stringify(stored));
}

function readGoogleDriveStored(): StoredPayload<GoogleDriveLibraryConfiguration> {
  return readStoredFromKey<GoogleDriveLibraryConfiguration>(GOOGLE_DRIVE_LIBRARIES_STORAGE_KEY);
}

function writeGoogleDriveStored(stored: StoredPayload<GoogleDriveLibraryConfiguration>): void {
  localStorage.setItem(GOOGLE_DRIVE_LIBRARIES_STORAGE_KEY, JSON.stringify(stored));
}

function readStoredFromKey<Entry>(storageKey: string): StoredPayload<Entry> {
  const plaintext = localStorage.getItem(storageKey);
  if (!plaintext) return { version: 1, libraries: {} };
  try {
    return JSON.parse(plaintext) as StoredPayload<Entry>;
  } catch {
    throw new Error(localize('error.localConfigurationCorrupt'));
  }
}

function localLibraryId(scope: string): string {
  return `library-${scope}`;
}
