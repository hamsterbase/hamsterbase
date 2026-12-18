import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';

const directory = new URL('../source/', import.meta.url);
const lock = JSON.parse(
  await readFile(new URL('lock.json', directory), 'utf8')
);
for (const [name, algorithm, expected] of [
  ['pdfium-source.tar.gz', 'sha256', lock.archiveSha256],
  ['zlib-1.2.13.tar.gz', 'sha512', lock.zlibPort.sha512],
]) {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(new URL(name, directory)))
    hash.update(chunk);
  if (hash.digest('hex') !== expected)
    throw Error(
      name + ' 校验失败，请获取 packages/ebook/pdfium 的 Git LFS 源码文件'
    );
}
if (process.argv.includes('--toolchain'))
  console.log(lock.emscripten, lock.archiveSha256.slice(0, 16));
