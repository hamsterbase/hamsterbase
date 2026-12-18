import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { pdfiumAsset, pdfiumBase } from '../pdfium/assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'lib');
const local = createRequire(import.meta.url);
const translationEntry = path.resolve(root, '../translation/src/index.ts');

export async function buildSdk() {
  await mkdir(out, { recursive: true });
  const config = {
    absWorkingDir: root,
    bundle: true,
    // Keep the character pairs as UTF-8 instead of doubling them into escapes.
    charset: 'utf8',
    platform: 'browser',
    target: ['chrome87', 'safari17.4'],
    legalComments: 'eof',
    logLevel: 'silent',
    alias: {
      '@hamsterbase-modules/translation': translationEntry,
    },
  };
  async function worker(name, contents) {
    const result = await build({
      ...config,
      format: 'iife',
      minify: true,
      write: false,
      stdin: { contents, resolveDir: root },
    });
    const script = result.outputFiles[0].text;
    await writeFile(path.join(out, name), script);
    return script;
  }
  const generic = await worker(
    'ebook.worker.js',
    "import {startEbookWorker} from './src/worker'; startEbookWorker();",
  );
  const pdf = await worker('pdf.worker.js', "import './src/pdf-worker';");
  await build({
    ...config,
    format: 'esm',
    outdir: out,
    entryPoints: {
      index: 'src/index.ts',
      internal: 'src/client/index.ts',
    },
    define: {
      __EBOOK_WORKER__: JSON.stringify(generic),
      __PDF_WORKER__: JSON.stringify(pdf),
    },
  });
  await build({
    ...config,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    entryPoints: ['src/index.ts'],
    outfile: path.join(out, 'node.js'),
    inject: [path.join(root, 'src/node.ts')],
    define: { __EBOOK_WORKER__: '""', __PDF_WORKER__: '""' },
    banner: {
      js: "import {createRequire as __createRequire} from 'node:module';const require=__createRequire(import.meta.url);",
    },
  });
  const wasm = local.resolve('@embedpdf/pdfium/pdfium.wasm');
  for (const [name, source] of [
    ['pdfium.wasm', await pdfiumBase()],
    ['pdfium-range.wasm', await pdfiumAsset()],
  ]) {
    const destination = path.join(out, name);
    if (source !== destination) await copyFile(source, destination);
  }
  for (const name of ['LICENSE', 'LICENSE.pdfium']) {
    await copyFile(
      path.resolve(path.dirname(wasm), '..', name),
      path.join(out, name === 'LICENSE' ? 'LICENSE.embedpdf' : name),
    );
  }
  await copyFile(
    path.resolve(path.dirname(local.resolve('fflate')), '../LICENSE'),
    path.join(out, 'LICENSE.fflate'),
  );
  await copyFile(
    path.join(path.dirname(local.resolve('@noble/hashes/sha2.js')), 'LICENSE'),
    path.join(out, 'LICENSE.noble-hashes'),
  );
  await copyFile(path.join(root, 'src/client/LICENSE.opencc'), path.join(out, 'LICENSE.opencc'));

  const tsc = path.resolve(path.dirname(local.resolve('typescript/package.json')), 'bin/tsc');
  const result = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('SDK 类型检查失败');

  await copyFile(path.join(root, 'src/interface.d.ts'), path.join(out, 'interface.d.ts'));
  await writeFile(path.join(out, 'index.d.ts'), "export * from './interface.js';\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildSdk();
}
