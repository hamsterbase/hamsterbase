import { localize } from '@/base/locales/nls';
import { access, constants, readdir, realpath, rm, stat } from 'node:fs/promises';
import type { FolderCreation } from '@/core/folderLibrary';
import {
  inspectFolderLibrary,
  initializeFolderLibrary,
  libraryName,
} from '@/services/synapse/common/folderLibraryConfig';
import { folderFiles, missing } from './folderFiles';
export {
  listGoogleDriveFolderLibraries,
  prepareS3Folder,
} from '@/services/synapse/common/folderLibraryConfig';

export async function inspectFolder(directory: string) {
  let folder: string;
  try {
    folder = await realpath(directory);
  } catch (error) {
    if (missing(error)) throw new Error(localize('folder.error.folderMissing'), { cause: error });
    throw new Error(localize('folder.error.invalidLibrary'), { cause: error });
  }
  return inspectFolderLibrary(folder, folderFiles(folder));
}

/** 验证所选路径是可写且为空的目录（忽略 macOS 访达自动生成的 .DS_Store）。 */
export async function validateEmptyFolder(directory: string) {
  let folder: string;
  try {
    folder = await realpath(directory);
    if (!(await stat(folder)).isDirectory()) throw new Error(localize('folder.error.notWritable'));
    await access(folder, constants.W_OK);
  } catch (error) {
    if (error instanceof Error && error.message === localize('folder.error.notWritable'))
      throw error;
    throw new Error(localize('folder.error.notWritable'), { cause: error });
  }
  const entries = await readdir(folder);
  if (entries.some((entry) => entry !== '.DS_Store'))
    throw new Error(localize('folder.error.notEmpty'));
  return folder;
}

export async function validateTargetFolder(directory: string | undefined, input: string) {
  libraryName(input);
  if (!directory) throw new Error(localize('folder.error.chooseEmptyFolder'));
  return validateEmptyFolder(directory);
}

export async function createFolderLibrary(directory: string | undefined, options: FolderCreation) {
  const folder = await validateTargetFolder(directory, options.name);
  await initializeFolderLibrary(folder, options, folderFiles(folder), (path) =>
    rm(path, { recursive: true, force: true }),
  );
  return folder;
}
