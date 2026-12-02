/** FS provider 使用的最小、环境无关文件系统协议。路径统一使用 `/` 分隔。 */
export interface FsDirectoryEntry {
  readonly name: string;
  readonly kind: 'file' | 'directory';
}

export interface FsLike {
  /** 文件不存在时返回 undefined。 */
  readFile(path: string): Promise<Uint8Array | undefined>;
  /**
   * 创建父目录并完整写入指定文件。需要原子发布时，调用方负责先写临时路径。
   * 不要求 fsync 文件或目录，不承诺突然断电后的持久性。
   */
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  /** 同目录内原子重命名并替换目标；不要求断电后的目录项持久性。 */
  rename(source: string, destination: string): Promise<void>;
  /** 只返回直接子项；目录不存在时返回空数组。 */
  readdir(path: string): Promise<readonly FsDirectoryEntry[]>;
  /** 文件不存在时幂等成功。 */
  remove(path: string): Promise<void>;
}

export function assertFsProviderDirectory(directory: string): void {
  if (directory === '') {
    throw new Error('FS provider directory must not be empty');
  }
}

function encodeName(key: string): string {
  return encodeURIComponent(key);
}

function decodeName(name: string): string {
  return decodeURIComponent(name);
}

function appendPath(root: string, segments: readonly string[]): string {
  const base = root.replace(/\/+$/, '');
  const suffix = segments.join('/');
  return base === '' ? `/${suffix}` : `${base}/${suffix}`;
}

function validSegments(value: string): string[] {
  const segments = value.split('/');
  if (
    segments.some(
      (segment) => segment === '' || segment === '.' || segment === '..',
    )
  ) {
    throw new Error(`invalid storage path: ${value}`);
  }
  return segments;
}

export function storagePath(root: string, key: string): string {
  return appendPath(root, validSegments(key).map(encodeName));
}

export function storageDirectoryPath(
  root: string,
  directory: string,
): string {
  if (directory === '') {
    return root.replace(/\/+$/, '') || '/';
  }
  if (!directory.endsWith('/')) {
    throw new Error(`invalid storage directory: ${directory}`);
  }
  return appendPath(
    root,
    validSegments(directory.slice(0, -1)).map(encodeName),
  );
}

function skippedEntryName(name: string): boolean {
  return name.includes('.tmp-');
}

export async function readDirectoryEntries(
  fs: FsLike,
  root: string,
  directory: string,
  includeDirectories = false,
): Promise<readonly FsDirectoryEntry[]> {
  const entries = await fs.readdir(storageDirectoryPath(root, directory));
  return entries
    .filter((entry) =>
      (includeDirectories || entry.kind === 'file')
      && !skippedEntryName(entry.name)
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function entryKey(directory: string, entry: FsDirectoryEntry): string {
  return `${directory}${decodeName(entry.name)}${
    entry.kind === 'directory' ? '/' : ''
  }`;
}
