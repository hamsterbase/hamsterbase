// Android WebView 限制主线程同步编译大型 Wasm。两个移动宿主共用 Loro 官方异步入口加载随包分发的模块。
import initialize from 'loro-crdt/web';

await initialize();
export * from 'loro-crdt/web';
