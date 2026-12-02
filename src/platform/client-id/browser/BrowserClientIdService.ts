import type { ClientIdService } from '../common/clientIdService';

const CLIENT_ID_STORAGE_KEY = 'hamsterbase.client-id.v1';
const MAX_CLIENT_ID_LENGTH = 128;

/** 基于浏览器 localStorage 持久化匿名随机客户端 ID；存储不可用时退回会话内随机 ID。 */
export class BrowserClientIdService implements ClientIdService {
  declare readonly _serviceBrand: undefined;
  readonly clientId: string;

  constructor() {
    this.clientId = loadOrCreateClientId();
  }
}

function loadOrCreateClientId(): string {
  try {
    const existing = globalThis.localStorage?.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && existing.length > 0 && existing.length <= MAX_CLIENT_ID_LENGTH) {
      return existing;
    }
    const created = generateClientId();
    globalThis.localStorage?.setItem(CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateClientId();
  }
}

function generateClientId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
