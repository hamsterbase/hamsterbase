import { createDecorator } from '@hamsterbase/foundation/instantiation';

export interface FileDownloadService {
  /** 浏览器发起下载后返回，系统文件选择器在用户取消时返回 false。 */
  save(bytes: Uint8Array, fileName: string, mediaType: string): void | Promise<boolean>;
}

export const IFileDownloadService = createDecorator<FileDownloadService>(
  'hamsterbase.fileDownload',
);
