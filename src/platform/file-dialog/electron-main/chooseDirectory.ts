import { dialog, type BrowserWindow } from 'electron';
import type { ChooseDirectory } from '../common/fileDialog';

export const chooseDirectory: ChooseDirectory<BrowserWindow> = async (owner, options) => {
  const result = await dialog.showOpenDialog(owner, {
    properties: options?.allowCreate ? ['openDirectory', 'createDirectory'] : ['openDirectory'],
  });
  return result.canceled ? undefined : result.filePaths[0];
};
