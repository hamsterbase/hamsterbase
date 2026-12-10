import { app, net, protocol } from 'electron';
import { LibraryRegistry } from './libraryRegistry';
import { chooseDirectory } from '@/platform/file-dialog/electron-main/chooseDirectory';
import { LibraryWindows } from './libraryWindows';
import { configMessages } from '@/base/locales/common/messages';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const scheme = 'hamsterbase';
const startUrl = new URL(
  (!app.isPackaged && process.env.HAMSTERBASE_DEV_URL) || `${scheme}://app/`,
);
const renderer = path.join(app.getAppPath(), 'dist');

protocol.registerSchemesAsPrivileged([
  {
    scheme,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

async function serveRenderer(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.host !== 'app' || request.method !== 'GET') return new Response(null, { status: 404 });

  // Vite 将脚本、字体和 WASM 放在 assets 目录。页面导航和刷新都从同一入口启动。
  if (!url.pathname.startsWith('/assets/')) {
    if (request.headers.get('accept')?.includes('text/html')) {
      return new Response(await readFile(path.join(renderer, 'index.html')), {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy':
            "script-src 'self' 'wasm-unsafe-eval' https://u.hamsterbase.com; worker-src 'self' blob:; object-src 'none'",
        },
      });
    }
    return new Response(null, { status: 404 });
  }

  const assets = path.join(renderer, 'assets');
  try {
    const file = path.resolve(assets, decodeURIComponent(url.pathname.slice('/assets/'.length)));
    if (!file.startsWith(assets + path.sep)) return new Response(null, { status: 404 });
    return await net.fetch(pathToFileURL(file).href);
  } catch {
    return new Response(null, { status: 404 });
  }
}

let windows: LibraryWindows | undefined;
const incoming: string[] = [];
app.on('open-file', (event, file) => {
  event.preventDefault();
  if (windows) void windows.openExternal(file);
  else incoming.push(file);
});
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (windows) void windows.activateFromExternal();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !windows?.keepsRunningInTray()) app.quit();
  });
  app
    .whenReady()
    .then(async () => {
      configMessages(app.getLocale());
      protocol.handle(scheme, serveRenderer);
      const manager = new LibraryWindows(
        await LibraryRegistry.load(app.getPath('userData')),
        startUrl,
        chooseDirectory,
      );
      await manager.start();
      windows = manager;
      for (const file of incoming) await manager.openExternal(file);
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
}
