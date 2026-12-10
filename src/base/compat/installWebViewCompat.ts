import { throwIfAborted } from '@/base/utils/abortSignal';
import { hasOwn } from '@/base/utils/hasOwn';
import { randomUuid } from '@/base/utils/randomUuid';

// 为第三方依赖和只读上游包（如 lowlight、hast、@hamsterbase/ui）兜底补齐 Chromium 87 缺失的基础运行时 API。
// 仅在宿主缺失对应方法时按需挂载，现代浏览器保持零修改。
function polyfillAt<T>(this: ArrayLike<T>, index: number): T | undefined {
  const length = this.length >>> 0;
  let relative = Math.trunc(index) || 0;
  if (relative < 0) relative += length;
  if (relative < 0 || relative >= length) return undefined;
  return this[relative];
}

function defineIfMissing(target: object, key: string, value: unknown): void {
  if (typeof (target as Record<string, unknown>)[key] === 'function') return;
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}

defineIfMissing(Object, 'hasOwn', hasOwn);
defineIfMissing(Array.prototype, 'at', polyfillAt);
defineIfMissing(String.prototype, 'at', polyfillAt);

const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
if (typedArrayPrototype && typedArrayPrototype !== Object.prototype) {
  defineIfMissing(typedArrayPrototype, 'at', polyfillAt);
}

if (typeof AbortSignal !== 'undefined' && AbortSignal.prototype) {
  defineIfMissing(AbortSignal.prototype, 'throwIfAborted', function (this: AbortSignal) {
    throwIfAborted(this);
  });
}

if (
  typeof globalThis.crypto !== 'undefined' &&
  typeof globalThis.crypto.randomUUID !== 'function'
) {
  try {
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      value: randomUuid,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  } catch {
    // 某些运行时的 Crypto 原型为只读属性时跳过挂载，产品源码统一调用 randomUuid()。
  }
}
