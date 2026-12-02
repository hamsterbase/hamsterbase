import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { errorMessage } from '@/base/utils/error';
import type { S3ConnectionConfig } from '@/core/storageConnection';
import { s3FormSchema } from '@/core/s3FormSchema';
import {
  ensureCloud,
  prepareS3Folder,
  remoteFor,
} from '@/services/synapse/common/folderLibraryConfig';
import { createFolderLibrary, validateEmptyFolder } from '@/electron/main/folderConfig';
import { backupPage, connectionPage, messagePage } from './setupPage';

async function readForm(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 32 * 1024) throw new Error('配置表单过大。');
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function parseConnection(form: URLSearchParams) {
  const result = s3FormSchema.safeParse({
    ...Object.fromEntries(form),
    forcePathStyle: form.has('forcePathStyle'),
  });
  if (!result.success) throw new Error(result.error.issues[0]?.message ?? '请检查 S3 连接配置。');
  const { name, ...fields } = result.data;
  const sessionToken = form.get('sessionToken')?.trim();
  return { name, connection: sessionToken ? { ...fields, sessionToken } : fields };
}

/** 配置口令仅授予当前进程一次建库操作。确认页单独绑定已展示的恢复短语。 */
export async function serveFolderSetup(directory: string) {
  const folder = await validateEmptyFolder(directory);
  const token = randomBytes(18).toString('base64url');
  let origin: string;
  let pending:
    | { name: string; connection: S3ConnectionConfig; phrase: string; confirmation: string }
    | undefined;
  let status: 'created' | 'restored' | undefined;
  let busy = false;
  let expired = false;

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const send = (code: number, html: string) => {
      response.writeHead(code, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      });
      response.end(html);
    };
    if (`http://${request.headers.host}` !== origin) return send(403, '地址无效。');
    if (request.method === 'GET' && request.url === '/') return send(200, connectionPage(folder));
    const confirming = request.url === '/confirm';
    if (request.method !== 'POST' || (request.url !== '/setup' && !confirming))
      return send(404, '页面不存在。');
    if (request.headers.origin !== origin) return send(403, '请从本机配置页提交。');
    if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded')
      return send(415, '请使用配置表单提交。');

    const form = await readForm(request);
    if (expired || status) return send(410, '本次配置已结束。');
    if (busy) return send(409, '正在验证或保存，请稍候。');
    const expected = confirming ? pending?.confirmation : token;
    if (!expected || expected !== form.get(confirming ? 'confirmation' : 'token'))
      return send(403, messagePage(folder, '验证失败', '本次配置口令或备份确认已失效。', true));
    busy = true;
    try {
      if (confirming && pending) {
        if (!form.has('backedUp')) throw new Error('请先备份恢复短语。');
        await validateEmptyFolder(folder);
        await ensureCloud(remoteFor(pending.connection), pending.phrase);
        await createFolderLibrary(folder, {
          name: pending.name,
          connection: pending.connection,
          backedUpRecoveryPhrase: pending.phrase,
        });
        status = 'created';
      } else {
        const { name, connection } = parseConnection(form);
        const mode = form.get('mode');
        if (mode === 'create') {
          const phrase = await prepareS3Folder(connection);
          const confirmation = randomBytes(24).toString('base64url');
          pending = { name, connection, phrase, confirmation };
          return send(200, backupPage(folder, phrase, confirmation));
        }
        if (mode !== 'restore') throw new Error('请选择新建或恢复资料库。');
        await createFolderLibrary(folder, {
          name,
          connection,
          recoveryPhrase: form.get('phrase') ?? '',
        });
        status = 'restored';
      }
      pending = undefined;
      send(
        200,
        messagePage(
          folder,
          status === 'created' ? '资料库已创建' : '资料库已恢复',
          '可关闭此页面，运行 sync full 获取最新目录。',
        ),
      );
      server.close();
    } catch (error) {
      send(400, messagePage(folder, '配置未完成', errorMessage(error), true));
    } finally {
      busy = false;
    }
  }

  const server = createServer({ requestTimeout: 30_000 }, (request, response) => {
    void handle(request, response).catch(() => {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('无法读取配置表单。');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  console.error(JSON.stringify({ url: origin, token, folder }));
  const timeout = setTimeout(() => {
    expired = true;
    server.close();
  }, 15 * 60_000);
  try {
    await once(server, 'close');
    if (!status) throw new Error('配置口令已过期，可重新运行 setup。');
    return { status, folder };
  } finally {
    clearTimeout(timeout);
    pending = undefined;
  }
}
