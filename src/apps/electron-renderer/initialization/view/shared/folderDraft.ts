export interface FolderDraft {
  readonly name: string;
  readonly folder: string;
}

export function folderBaseName(folder: string): string {
  return folder.split(/[\\/]/).filter(Boolean).pop() ?? '';
}
