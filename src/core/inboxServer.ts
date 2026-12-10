import type { AppLocale } from '@/base/locales/common/locale';

export const DEFAULT_INBOX_SERVER_PORT = 38412;
export const MIN_INBOX_SERVER_PORT = 1024;
export const MAX_INBOX_SERVER_PORT = 65535;

/** WHATWG Fetch 规范中在 1024–65535 范围内被浏览器禁止访问的端口。 */
const BROWSER_BLOCKED_PORTS = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080,
]);

export type InboxServerStatus = 'stopped' | 'running' | 'error';

export interface InboxServerState {
  readonly enabled: boolean;
  readonly port: number;
  readonly token: string;
  readonly status: InboxServerStatus;
  readonly endpoint: string;
  readonly error?: string;
}

export function inboxServerEndpoint(port: number): string {
  return `http://127.0.0.1:${port}/inbox`;
}

export function isBrowserBlockedPort(port: number): boolean {
  return BROWSER_BLOCKED_PORTS.has(port);
}

export function inboxServerDocsUrl(locale: AppLocale): string {
  return locale === 'zh-CN'
    ? 'https://hamsterbase.com/next/zh/docs/inbox-api/'
    : 'https://hamsterbase.com/next/docs/inbox-api/';
}
