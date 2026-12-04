// 只将鸿蒙 ABI 和共用搜索资源放入 HAP。
import { cp } from 'node:fs/promises';
const source = new URL('../packages/local-search/', import.meta.url);
const entry = new URL('entry/', import.meta.url);
await Promise.all([
  cp(new URL('harmony/', source), new URL('libs/', entry), { recursive: true }),
  cp(new URL('search-data/', source), new URL('src/main/resources/rawfile/search/', entry), { recursive: true }),
]);
