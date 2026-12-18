import { localize } from '@/base/locales/nls';
import type { MobileFiles } from './mobileHost';
import type { MobileNativeBridge } from './mobileNativeBridge';

const PART_BYTES = 192 * 1024;

// 每次桥接一个有界分段，小数组转换也不展开整篇快照。
function encode(bytes: Uint8Array) {
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 4096)
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 4096)));
  return btoa(parts.join(''));
}

export class MobileBridgeFiles implements MobileFiles {
  constructor(
    private readonly plugin: MobileNativeBridge,
    private readonly privateFileToken?: string,
  ) {}

  async readFile(path: string) {
    if (!this.privateFileToken) return this.readFileViaBridge(path);
    let response: Response;
    try {
      response = await fetch(`/_hb_private_file?path=${encodeURIComponent(path)}`, {
        headers: { 'X-HB-File-Token': this.privateFileToken },
        cache: 'no-store',
      });
    } catch {
      return this.readFileViaBridge(path);
    }
    if (!response.ok) throw new Error(localize('mobile.incompleteRead'));
    if (response.headers.get('X-HB-File-Missing') === '1') return undefined;

    const type = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    const size = response.headers.get('X-HB-File-Size');
    if (type !== 'application/octet-stream' || size === null || !/^\d+$/.test(size)) {
      return this.readFileViaBridge(path);
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await response.arrayBuffer();
    } catch {
      return this.readFileViaBridge(path);
    }
    if (buffer.byteLength !== Number(size)) throw new Error(localize('mobile.incompleteRead'));
    return new Uint8Array(buffer);
  }

  private async readFileViaBridge(path: string) {
    let part = await this.plugin.readFile({ path });
    if (part.size === undefined) return undefined;
    let handle = part.handle;
    try {
      const bytes = new Uint8Array(part.size);
      let offset = 0;
      for (;;) {
        const decoded = atob(part.data!);
        for (let i = 0; i < decoded.length; i++) bytes[offset++] = decoded.charCodeAt(i);
        if (!part.handle) break;
        part = await this.plugin.readFile({ handle: part.handle });
        handle = part.handle;
      }
      if (offset !== bytes.length) throw new Error(localize('mobile.incompleteRead'));
      return bytes;
    } finally {
      if (handle) await this.plugin.closeFile({ handle });
    }
  }

  async writeFile(path: string, bytes: Uint8Array) {
    let handle: string | undefined;
    try {
      for (let offset = 0; ; offset += PART_BYTES) {
        const last = offset + PART_BYTES >= bytes.length;
        ({ handle } = await this.plugin.writeFile({
          path: handle ? undefined : path,
          handle,
          last,
          data: encode(bytes.subarray(offset, offset + PART_BYTES)),
        }));
        if (last) return;
      }
    } finally {
      if (handle) await this.plugin.closeFile({ handle });
    }
  }

  rename(source: string, destination: string) {
    return this.plugin.rename({ source, destination });
  }
  remove(path: string) {
    return this.plugin.remove({ path });
  }
  async readdir(path: string) {
    return (await this.plugin.readdir({ path })).entries;
  }
  async size(path: string) {
    return (await this.plugin.size({ path })).bytes;
  }
  removeTree(path: string) {
    return this.plugin.removeTree({ path });
  }
  cleanTemporaryFiles() {
    return this.plugin.cleanTemporaryFiles();
  }
}
