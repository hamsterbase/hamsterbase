import { resourceManager } from '@kit.LocalizationKit';

const HOST = 'hamsterbase.localhost';
const PORT = '8443';
export const APP_ORIGIN = 'https://' + HOST + ':' + PORT;
export const BRIDGE_PERMISSION = '{"javascriptProxyPermission":{"urlPermissionList":[' +
  '{"scheme":"https","host":"' + HOST + '","port":"' + PORT + '","path":""}]}}';

const MIME: Record<string, string> = {
  'html': 'text/html', 'js': 'text/javascript', 'css': 'text/css', 'wasm': 'application/wasm',
  'png': 'image/png', 'svg': 'image/svg+xml', 'woff': 'font/woff', 'woff2': 'font/woff2', 'ttf': 'font/ttf',
};
// MHTML 快照中的 CSS @import 会指向内嵌的 data: 样式表。
const POLICY = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' data:; " +
  "img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob: data:; " +
  "frame-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' https: http: blob: data:; " +
  "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function respond(code: number, reason: string, mime: string, data: Resource | string): WebResourceResponse {
  const response = new WebResourceResponse();
  response.setResponseData(data);
  response.setResponseCode(code);
  response.setReasonMessage(reason);
  response.setResponseMimeType(mime);
  response.setResponseEncoding('utf-8');
  response.setResponseHeader([
    { headerKey: 'Content-Security-Policy', headerValue: POLICY },
    { headerKey: 'X-Content-Type-Options', headerValue: 'nosniff' },
  ]);
  response.setResponseIsReady(true);
  return response;
}

export class BundledWeb {
  private readonly assets: Set<string>;

  constructor(resources: resourceManager.ResourceManager) {
    this.assets = new Set(resources.getRawFileListSync('web/assets'));
  }

  intercept(request: WebResourceRequest): WebResourceResponse | null {
    const address = request.getRequestUrl();
    if (!address.startsWith(APP_ORIGIN + '/')) {
      return request.isMainFrame() ? respond(403, 'Forbidden', 'text/plain', '') : null;
    }
    const path = address.slice(APP_ORIGIN.length + 1).split(/[?#]/, 1)[0];
    if (request.getRequestMethod() === 'GET') {
      if (request.isMainFrame() && (path === '' || path === 'index.html' ||
        path === 'mobile' || path.startsWith('mobile/'))) {
        return respond(200, 'OK', MIME['html'], $rawfile('web/index.html'));
      }
      if (path.startsWith('assets/') && this.assets.has(path.slice('assets/'.length))) {
        const extension = path.slice(path.lastIndexOf('.') + 1);
        return respond(200, 'OK', MIME[extension] ?? 'application/octet-stream', $rawfile('web/' + path));
      }
    }
    return respond(404, 'Not Found', 'text/plain', '');
  }
}
