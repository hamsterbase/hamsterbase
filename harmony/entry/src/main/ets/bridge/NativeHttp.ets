import { rcp } from '@kit.RemoteCommunicationKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { url } from '@kit.ArkTS';

export interface HttpOptions {
  id: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  hasBody: boolean;
  reload: boolean;
  connectTimeout?: number;
}

interface Transfer {
  session: rcp.Session;
  request: rcp.Request;
  cancelled: boolean;
}

export function validateHttpUrl(input: string): void {
  const parsed = url.URL.parseURL(input);
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error('Invalid HTTP URL');
  }
}

export class NativeHttp {
  private readonly active = new Map<string, Transfer>();

  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  abort(id: string): void {
    const transfer = this.active.get(id);
    if (transfer) {
      transfer.cancelled = true;
      transfer.session.cancel(transfer.request);
    }
  }

  cancelAll(): void {
    for (const id of this.active.keys()) this.abort(id);
  }

  async send(input: HttpOptions): Promise<string> {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.id) || this.active.has(input.id)) {
      throw new Error('Invalid request ID');
    }
    validateHttpUrl(input.url);
    const temporary = this.root + '/.tmp-' + input.id;
    const headers = input.headers;
    headers['accept-encoding'] = 'identity';
    if (input.reload) headers['cache-control'] = 'no-cache';
    // URL 已经完成 SigV4 签名；校验后的原始字符串直接交给传输层。
    const request = new rcp.Request(input.url, input.method, headers,
      input.hasBody ? new rcp.UploadFromFile(temporary + '-in') : undefined);
    request.configuration = { transfer: {
      autoRedirect: false,
      timeout: { connectMs: input.connectTimeout || 30000, transferMs: 120000 },
    } };
    const session = rcp.createSession();
    const transfer: Transfer = { session, request, cancelled: false };
    this.active.set(input.id, transfer);
    let output: fs.File | undefined;
    try {
      output = await fs.open(temporary + '-out', fs.OpenMode.CREATE | fs.OpenMode.TRUNC |
        fs.OpenMode.WRITE_ONLY | fs.OpenMode.NOFOLLOW);
      if (transfer.cancelled) throw new Error('Request cancelled');
      request.destination = { kind: 'file', file: output };
      const response = await session.fetch(request);
      const normalized: Record<string, string> = {};
      for (const name of Object.keys(response.headers)) {
        const value = response.headers[name];
        if (value !== undefined) normalized[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
      }
      return JSON.stringify({ status: response.statusCode, headers: normalized });
    } catch (error) {
      // 错误信息可能包含签名参数，只把错误类别交给 WebView。
      const code = (error as BusinessError).code === 1007900028 ? 'TIMEOUT' : 'NETWORK';
      return JSON.stringify({ error: code });
    } finally {
      this.active.delete(input.id);
      session.close();
      if (output) await fs.close(output);
    }
  }
}
