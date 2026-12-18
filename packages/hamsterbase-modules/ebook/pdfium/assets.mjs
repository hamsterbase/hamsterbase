import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rename, stat, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const require = createRequire(import.meta.url);
const exec = promisify(execFile);
const published = require.resolve('@embedpdf/pdfium/pdfium.wasm');
const output = fileURLToPath(new URL('../.generated/pdfium/', import.meta.url));
const vendor = fileURLToPath(new URL('./wasm/', import.meta.url));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

async function manifest() {
  return JSON.parse(await readFile(path.join(vendor, 'manifest.json'), 'utf8'));
}
async function shipped(digest, name) {
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('PDFium 构建清单无效');
  const vendored = path.join(vendor, digest + '.wasm');
  const packaged = fileURLToPath(new URL('../lib/' + name, import.meta.url));
  for (const file of [vendored, packaged]) {
    let bytes;
    try {
      bytes = await readFile(file);
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      throw e;
    }
    if (
      bytes.length < 1024 &&
      bytes
        .toString('ascii')
        .startsWith('version https://git-lfs.github.com/spec/')
    )
      continue;
    if (sha256(bytes) === digest) return file;
    if (file === vendored) throw Error('PDFium 构建产物校验失败：' + file);
  }
}
export async function pdfiumBase() {
  return (await shipped((await manifest()).base, 'pdfium.wasm')) || published;
}

async function rangeAsset(source, bundle) {
  const optimizer = require.resolve('binaryen/bin/wasm-opt');
  const version = JSON.parse(
    await readFile(
      path.resolve(path.dirname(optimizer), '../package.json'),
      'utf8'
    )
  ).version;
  const flags = [
    '--mvp-features',
    '--enable-mutable-globals',
    '--enable-bulk-memory',
    '--enable-sign-ext',
    '--enable-nontrapping-float-to-int',
    '--asyncify',
    '--pass-arg=asyncify-imports@__ebook_no_import',
    '-Oz',
  ];
  const key = createHash('sha256')
    .update(flags.join(' '))
    .update(version)
    .update(await readFile(source))
    .digest('hex')
    .slice(0, 20);
  if (bundle?.transformKey === key) {
    const file = await shipped(bundle.range, 'pdfium-range.wasm');
    if (file) return { key, file };
  }
  await mkdir(output, { recursive: true });
  const file = path.join(output, key + '.wasm');
  try {
    await stat(file);
    return { key, file };
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const tmp = file + '.' + randomUUID();
  try {
    // PDFium invokes FPDF_FILEACCESS through its indirect table. Keep indirect calls instrumented.
    await exec(process.execPath, [optimizer, source, ...flags, '-o', tmp], {
      maxBuffer: 1024 * 1024,
    });
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
  return { key, file };
}
export async function pdfiumAsset() {
  const bundle = await manifest();
  const source = (await shipped(bundle.base, 'pdfium.wasm')) || published;
  return (await rangeAsset(source, bundle)).file;
}

async function atomic(file, bytes) {
  const tmp = file + '.' + randomUUID();
  try {
    await writeFile(tmp, bytes);
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}
async function installSource(file) {
  // The browser and Node share the pinned JS bindings. Verify their ABI before publishing a rebuild.
  const data = await readFile(file);
  const [source, reference] = await Promise.all([
    WebAssembly.compile(data),
    WebAssembly.compile(await readFile(published)),
  ]);
  const key = (symbol) => [symbol.module, symbol.name, symbol.kind].join('/');
  const imports = new Set(WebAssembly.Module.imports(reference).map(key));
  const exports = new Set(WebAssembly.Module.exports(source).map(key));
  if (
    WebAssembly.Module.imports(source).some((s) => !imports.has(key(s))) ||
    WebAssembly.Module.exports(reference).some((s) => !exports.has(key(s)))
  ) {
    throw new Error('源码构建与锁定版本的 PDFium JS 绑定不兼容');
  }
  const derived = await rangeAsset(file);
  const bytes = await readFile(derived.file);
  const bundle = {
    base: sha256(data),
    range: sha256(bytes),
    transformKey: derived.key,
  };
  await mkdir(vendor, { recursive: true });
  await atomic(path.join(vendor, bundle.base + '.wasm'), data);
  await atomic(path.join(vendor, bundle.range + '.wasm'), bytes);
  await atomic(
    path.join(vendor, 'manifest.json'),
    JSON.stringify(bundle, null, 2) + '\n'
  );
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) &&
  process.argv[2] === '--use-source'
) {
  await installSource(process.argv[3]);
}
