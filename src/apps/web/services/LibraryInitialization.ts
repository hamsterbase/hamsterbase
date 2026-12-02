import type {
  CreateLibraryRequest,
  LibraryConfiguration,
  RestoreLibraryRequest,
  WebLibraryConfigurationStore,
} from './libraryConfiguration';
import { localize } from '@/base/locales/nls';
import { generateRecoveryPhrase } from '@/core/recoveryPhrase';
import { SNAPSHOT_GZIP_MEDIA_TYPES, type S3StorageConnection } from '@/core/storageConnection';
import { createS3Remote } from '@/services/synapse/common/createS3Remote';
import {
  createLibrary,
  deriveLibraryScope,
  probeObjectStorage,
  verifyLibrary,
} from '@hamsterbase-vendor/synapse';
import { createMemoryLocalBackend } from '@hamsterbase-vendor/synapse/providers/local-backend/memory';

export const LIBRARY_CONFIGURATION_STORAGE_KEY = 'hamsterbase.configuration.v1';
export const CURRENT_LIBRARY_STORAGE_KEY = 'hamsterbase.configuration.current-library-id.v1';

/** localStorage 中的原始 JSON，保存时保留顶层未知字段和未被覆盖的资料库条目。 */
interface StoredPayload {
  libraries: Record<string, LibraryConfiguration>;
  [key: string]: unknown;
}

/**
 * 初始化阶段唯一的 Library 配置入口。
 *
 * 这个 class 无实例状态、不依赖 service；配置直接存入 localStorage，远端校验直接调用
 * Synapse package。正式 Library 的加载由页面 reload 后的 main.tsx 负责。
 */
export class LibraryInitialization implements WebLibraryConfigurationStore {
  async list(): Promise<readonly LibraryConfiguration[]> {
    const libraries = Object.values(readStored().libraries);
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
  async create(request: CreateLibraryRequest): Promise<LibraryConfiguration> {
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
    const configuration: LibraryConfiguration = {
      libraryId: localLibraryId(libraryScope),
      libraryScope,
      name: request.name,
      createdAt: request.createdAt ?? Date.now(),
      storage,
      recoveryPhrase,
    };
    return saveConfiguration(configuration);
  }

  async restore(request: RestoreLibraryRequest): Promise<LibraryConfiguration> {
    const { recoveryPhrase, storage } = request;
    const libraryScope = await deriveLibraryScope(recoveryPhrase);
    const libraryId = localLibraryId(libraryScope);
    assertLibraryNotRegistered(readStored(), libraryId);
    await verifyLibrary({ remote: createS3Remote(storage), recoveryPhrase });
    const configuration: LibraryConfiguration = {
      libraryId,
      libraryScope,
      name: request.name,
      createdAt: Date.now(),
      storage,
      recoveryPhrase,
    };
    return saveConfiguration(configuration);
  }

  async delete(targetLibraryId: string): Promise<void> {
    const stored = readStored();
    delete stored.libraries[targetLibraryId];
    writeStored(stored);
    if (localStorage.getItem(CURRENT_LIBRARY_STORAGE_KEY) === targetLibraryId) {
      localStorage.removeItem(CURRENT_LIBRARY_STORAGE_KEY);
    }
  }

  async current(targetLibraryId?: string): Promise<LibraryConfiguration | undefined> {
    const id = targetLibraryId ?? localStorage.getItem(CURRENT_LIBRARY_STORAGE_KEY);
    if (id === null) return undefined;
    const configuration = readStored().libraries[id];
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

function saveConfiguration(configuration: LibraryConfiguration): LibraryConfiguration {
  const stored = readStored();
  assertLibraryNotRegistered(stored, configuration.libraryId);
  stored.libraries[configuration.libraryId] = configuration;
  writeStored(stored);
  localStorage.setItem(CURRENT_LIBRARY_STORAGE_KEY, configuration.libraryId);
  return configuration;
}

function assertLibraryNotRegistered(stored: StoredPayload, libraryId: string): void {
  if (Object.hasOwn(stored.libraries, libraryId)) {
    throw new Error(localize('error.libraryAlreadyExists'));
  }
}

function readStored(): StoredPayload {
  const plaintext = localStorage.getItem(LIBRARY_CONFIGURATION_STORAGE_KEY);
  if (!plaintext) return { version: 1, libraries: {} };
  try {
    return JSON.parse(plaintext) as StoredPayload;
  } catch {
    throw new Error(localize('error.localConfigurationCorrupt'));
  }
}

function writeStored(stored: StoredPayload): void {
  localStorage.setItem(LIBRARY_CONFIGURATION_STORAGE_KEY, JSON.stringify(stored));
}

function localLibraryId(scope: string): string {
  return `library-${scope}`;
}
