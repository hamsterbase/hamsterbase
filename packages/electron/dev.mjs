import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import electron from 'electron';
import { createServer } from 'vite';

const project = path.resolve(import.meta.dirname, '../..');

// 固定开发来源，让资料库配置和 IndexedDB 在重启后仍然可用。
const server = await createServer({
  root: project,
  server: { host: '127.0.0.1', port: 5175, strictPort: true },
});
try {
  await server.listen();
  server.printUrls();
  const env = { ...process.env, HAMSTERBASE_DEV_URL: server.resolvedUrls.local[0] };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [project, ...process.argv.slice(2)], { env, stdio: 'inherit' });
  process.once('SIGINT', () => child.kill('SIGINT'));
  process.once('SIGTERM', () => child.kill('SIGTERM'));
  const [code, signal] = await once(child, 'exit');
  process.exitCode = code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1);
} finally {
  await server.close();
}
