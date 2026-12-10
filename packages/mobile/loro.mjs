// Android WebView 限制主线程同步编译大型 Wasm，且旧版 WebView（Chromium < 89）不支持顶层 await。
// 改由应用启动流程在导入依赖 loro-crdt 的模块前显式调用 ensureLoroInitialized() 完成初始化。
import initialize from 'loro-crdt/web';

let ready;

export function ensureLoroInitialized() {
  ready ??= initialize();
  return ready;
}

export * from 'loro-crdt/web';
