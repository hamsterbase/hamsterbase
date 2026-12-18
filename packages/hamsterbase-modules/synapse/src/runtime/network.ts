import type { NetworkType } from './config.js';

export interface NetworkState {
  readonly online: boolean;
  readonly type: NetworkType;
  readonly reconnected?: boolean;
}

/** 浏览器和 WebView 的连接类型可能不可用。Electron 可把同样的事件转给主进程。 */
export function watchNetwork(listener: (state: NetworkState) => void) {
  const navigator = globalThis.navigator as
    | (Navigator & {
        connection?: EventTarget & { readonly type?: string };
      })
    | undefined;
  const connection = navigator?.connection;
  const notify = (online: boolean, reconnected = false) => {
    const type = online && connection?.type;
    listener({
      online,
      reconnected,
      type: type === 'wifi' || type === 'ethernet' || type === 'cellular' ? type : 'unknown',
    });
  };
  const offline = () => notify(false);
  const online = () => notify(true, true);
  const change = () => notify(navigator?.onLine !== false);
  globalThis.addEventListener?.('offline', offline);
  globalThis.addEventListener?.('online', online);
  connection?.addEventListener('change', change);
  change();
  return () => {
    globalThis.removeEventListener?.('offline', offline);
    globalThis.removeEventListener?.('online', online);
    connection?.removeEventListener('change', change);
  };
}
