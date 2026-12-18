import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { localize } from '@hamsterbase/i18n';
import { createTimeoutSignal, randomUuid } from '@hamsterbase/base';
import {
  GoogleAuthRevokedError,
  GoogleOAuthCancelledError,
  type GoogleDriveTokenProvider,
  type GoogleDriveTokens,
} from './core/googleDrive';

/**
 * 公开的 Google OAuth Web Client ID（不含任何私钥）。
 * 支持通过运行时注入、构建环境变量或向 Cloud 配置端点动态读取。
 */
export const DEFAULT_GOOGLE_OAUTH_CLIENT_ID =
  '457316630457-o6hp8k22t5rs2j6lr0toq3ll9tnevpr2.apps.googleusercontent.com';
export const DEFAULT_GOOGLE_OAUTH_ORIGIN = 'https://oauth.hamsterbase.com';

const GOOGLE_OAUTH_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/drive.appdata',
].join(' ');

const SESSION_POLL_INTERVAL_MS = 1000;
const SESSION_TIMEOUT_MS = 180_000;
const REFRESH_BUFFER_MS = 60_000;

export interface GoogleOAuthRuntimeOverride {
  readonly cloudOrigin?: string;
  readonly clientId?: string;
  readonly authEndpoint?: string;
  readonly driveApiOrigin?: string;
}

export interface GoogleOAuthEnvironment {
  readonly fetch?: typeof fetch;
  /** 桌面客户端使用 'tab' 交由系统默认浏览器打开，网页版默认使用 'popup' 居中弹窗。 */
  readonly openMode?: 'popup' | 'tab';
  /** 自定义打开授权地址的方式（例如原生移动端宿主 openExternal）。 */
  readonly openExternal?: (url: string) => Promise<void> | void;
  readonly signal?: AbortSignal;
}

const configResponseSchema = z.object({
  clientId: z.string().min(1),
});

const sessionResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('reauthorize') }),
  z.object({
    status: z.literal('denied'),
    error: z.string().optional(),
  }),
  z.object({
    status: z.literal('authorized'),
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    expiresIn: z.number().positive(),
    scope: z.string().optional(),
    idToken: z.string().optional(),
  }),
]);

const refreshResponseSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.number().positive(),
  refreshToken: z.string().min(1).optional(),
  idToken: z.string().optional(),
});

let cachedRemoteClientId: { origin: string; clientId: string } | undefined;

export function getGoogleOAuthRuntimeOverride(): GoogleOAuthRuntimeOverride | undefined {
  return (globalThis as { hamsterbaseGoogleOAuthConfig?: GoogleOAuthRuntimeOverride })
    .hamsterbaseGoogleOAuthConfig;
}

export function resolveGoogleOAuthCloudOrigin(): string {
  const override = getGoogleOAuthRuntimeOverride()?.cloudOrigin?.trim();
  if (override) return override.replace(/\/+$/, '');

  const viteEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const viteOrigin = (
    viteEnv?.VITE_GOOGLE_OAUTH_ORIGIN ?? viteEnv?.VITE_HAMSTERBASE_CLOUD_ORIGIN
  )?.trim();
  if (viteOrigin) return viteOrigin.replace(/\/+$/, '');

  const nodeEnvMap = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env;
  const nodeEnv =
    nodeEnvMap?.HAMSTERBASE_GOOGLE_OAUTH_ORIGIN ?? nodeEnvMap?.HAMSTERBASE_CLOUD_ORIGIN;
  if (nodeEnv?.trim()) return nodeEnv.trim().replace(/\/+$/, '');

  const loc = globalThis.location;
  const devUrl = nodeEnvMap?.HAMSTERBASE_DEV_URL?.trim();
  const parsedDevUrl = devUrl ? URL.parse(devUrl) : undefined;
  const protocol = loc?.protocol ?? parsedDevUrl?.protocol;
  const hostname = loc?.hostname ?? parsedDevUrl?.hostname;
  if (protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1')) {
    return 'http://localhost:3000';
  }
  return DEFAULT_GOOGLE_OAUTH_ORIGIN;
}

export function resolveGoogleDriveApiOrigin(): string {
  const override = getGoogleOAuthRuntimeOverride()?.driveApiOrigin?.trim();
  if (override) return override.replace(/\/+$/, '');
  const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env?.HAMSTERBASE_GOOGLE_DRIVE_API_ORIGIN;
  if (nodeEnv?.trim()) return nodeEnv.trim().replace(/\/+$/, '');
  return 'https://www.googleapis.com';
}

function resolveGoogleAuthEndpoint(): string {
  const override = getGoogleOAuthRuntimeOverride()?.authEndpoint?.trim();
  if (override) return override;
  return 'https://accounts.google.com/o/oauth2/v2/auth';
}

async function resolveGoogleClientId(
  cloudOrigin: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<string> {
  const override = getGoogleOAuthRuntimeOverride()?.clientId?.trim();
  if (override) return override;

  const viteClientId = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.VITE_GOOGLE_OAUTH_CLIENT_ID?.trim();
  if (viteClientId) return viteClientId;

  const nodeClientId = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.GOOGLE_OAUTH_CLIENT_ID;
  if (nodeClientId?.trim()) return nodeClientId.trim();

  if (DEFAULT_GOOGLE_OAUTH_CLIENT_ID) return DEFAULT_GOOGLE_OAUTH_CLIENT_ID;

  if (cachedRemoteClientId?.origin === cloudOrigin) {
    return cachedRemoteClientId.clientId;
  }

  const data = await cloudJsonRequest(
    cloudOrigin,
    '/api/oauth/v1/google/config',
    { method: 'GET' },
    fetchImpl,
    signal,
  );
  const parsed = configResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(localize('googleDrive.oauthNotConfigured'));
  }
  cachedRemoteClientId = { origin: cloudOrigin, clientId: parsed.data.clientId };
  return parsed.data.clientId;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecodeUtf8(segment: string): string | undefined {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return undefined;
  }
}

export function decodeEmailFromIdToken(idToken?: string): string | undefined {
  if (!idToken) return undefined;
  const parts = idToken.split('.');
  if (parts.length < 2 || !parts[1]) return undefined;
  const json = base64UrlDecodeUtf8(parts[1]);
  if (!json) return undefined;
  try {
    const payload = JSON.parse(json) as { readonly email?: unknown };
    return typeof payload.email === 'string' && payload.email.trim()
      ? payload.email.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

function createPkcePair(): { readonly codeVerifier: string; readonly codeChallenge: string } {
  const random = crypto.getRandomValues(new Uint8Array(32));
  const codeVerifier = base64UrlEncode(random);
  const codeChallenge = base64UrlEncode(sha256(utf8ToBytes(codeVerifier)));
  return { codeVerifier, codeChallenge };
}

function openCenteredPopup(url: string): Window | null {
  const width = 520;
  const height = 660;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  return window.open(
    url,
    'hamsterbase-google-oauth',
    `popup=yes,width=${width},height=${height},left=${left},top=${top}`,
  );
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new GoogleOAuthCancelledError());
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new GoogleOAuthCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

class TransientCloudOAuthError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

function parseRetryAfterMs(header: string | null): number | undefined {
  const trimmed = header?.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    return Math.min(30_000, Math.max(1000, Number(trimmed) * 1000));
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isNaN(timestamp)) {
    return Math.min(30_000, Math.max(1000, timestamp - Date.now()));
  }
  return undefined;
}

async function cloudJsonRequest(
  cloudOrigin: string,
  path: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<unknown> {
  const request = createTimeoutSignal(20_000, signal);
  try {
    let response: Response;
    try {
      response = await fetchImpl(cloudOrigin + path, {
        ...init,
        cache: 'no-store',
        credentials: 'omit',
        signal: request.signal,
      });
    } catch (cause) {
      if (signal?.aborted) throw new GoogleOAuthCancelledError();
      throw new TransientCloudOAuthError(localize('account.networkError'), undefined, { cause });
    }
    const payload = (await response.json().catch((cause: unknown) => {
      if (signal?.aborted) throw new GoogleOAuthCancelledError();
      if (request.signal.aborted) {
        throw new TransientCloudOAuthError(localize('account.networkError'), undefined, { cause });
      }
      return undefined;
    })) as
      | {
          readonly data?: unknown;
          readonly error?: { readonly code?: string | number; readonly message?: string };
        }
      | undefined;
    const code = payload?.error?.code;
    if (code === 'E05C001') {
      throw new Error(localize('googleDrive.oauthNotConfigured'));
    }
    if (code === 'E05C002' || code === 'GOOGLE_AUTH_REVOKED' || response.status === 401) {
      throw new GoogleAuthRevokedError();
    }
    if (code === 'E05C005' || response.status === 429) {
      throw new TransientCloudOAuthError(
        localize('googleDrive.oauthRateLimited'),
        parseRetryAfterMs(response.headers.get('Retry-After')),
      );
    }
    if (response.status >= 500) {
      throw new TransientCloudOAuthError(localize('googleDrive.oauthExchangeFailed'));
    }
    if (!response.ok || payload?.error) {
      throw new Error(localize('googleDrive.oauthExchangeFailed'));
    }
    return payload?.data;
  } finally {
    request.dispose();
  }
}

/**
 * 发起跨平台统一的 Google Drive OAuth 授权（PKCE + Cloud 短时会话中继）：
 * - 桌面网页版打开居中授权小窗，授权完成后自动关闭；
 * - 桌面客户端（Electron）与手机版通过系统默认浏览器打开，避免内嵌 WebView 被 Google 拦截。
 */
export async function authorizeGoogleDrive(
  env: GoogleOAuthEnvironment = {},
): Promise<GoogleDriveTokens> {
  const fetchImpl = env.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const cloudOrigin = resolveGoogleOAuthCloudOrigin();
  const clientId = await resolveGoogleClientId(cloudOrigin, fetchImpl, env.signal);
  const redirectUri = `${cloudOrigin}/api/oauth/v1/google/callback`;
  const sessionId = randomUuid();
  const { codeVerifier, codeChallenge } = createPkcePair();

  const authUrl = new URL(resolveGoogleAuthEndpoint());
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', GOOGLE_OAUTH_SCOPES);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('state', sessionId);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  let popup: Window | null = null;
  let trackPopupClose = false;
  if (env.openExternal) {
    await env.openExternal(authUrl.toString());
  } else if (typeof window !== 'undefined') {
    if (env.openMode === 'tab') {
      window.open(authUrl.toString(), '_blank', 'noopener,noreferrer');
    } else {
      popup = openCenteredPopup(authUrl.toString());
      if (!popup) {
        throw new Error(localize('googleDrive.oauthPopupBlocked'));
      }
      trackPopupClose = true;
    }
  } else {
    throw new Error(localize('googleDrive.oauthPopupBlocked'));
  }

  const deadline = Date.now() + SESSION_TIMEOUT_MS;
  let closedGracePolls = 0;
  let nextPollDelayMs = SESSION_POLL_INTERVAL_MS;

  try {
    while (Date.now() < deadline) {
      await sleep(nextPollDelayMs, env.signal);
      nextPollDelayMs = SESSION_POLL_INTERVAL_MS;

      let raw: unknown;
      try {
        raw = await cloudJsonRequest(
          cloudOrigin,
          '/api/oauth/v1/google/session',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId, redirectUri, codeVerifier }),
          },
          fetchImpl,
          env.signal,
        );
      } catch (cause) {
        if (cause instanceof TransientCloudOAuthError && Date.now() + 1500 < deadline) {
          nextPollDelayMs = cause.retryAfterMs ?? SESSION_POLL_INTERVAL_MS;
          continue;
        }
        throw cause;
      }

      const parsed = sessionResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(localize('googleDrive.oauthExchangeFailed'));
      }

      if (parsed.data.status === 'authorized') {
        const email = decodeEmailFromIdToken(parsed.data.idToken);
        return {
          accessToken: parsed.data.accessToken,
          refreshToken: parsed.data.refreshToken,
          expiresAt: Date.now() + parsed.data.expiresIn * 1000,
          ...(email ? { email } : {}),
        };
      }

      if (parsed.data.status === 'reauthorize') {
        throw new Error(localize('googleDrive.oauthReauthorizeRequired'));
      }

      if (parsed.data.status === 'denied') {
        throw new GoogleOAuthCancelledError();
      }

      if (trackPopupClose && popup?.closed) {
        closedGracePolls += 1;
        // 留出 2 次宽限轮询，兼容回调页刚完成写入并执行 window.close() 的时序。
        if (closedGracePolls >= 2) {
          throw new GoogleOAuthCancelledError();
        }
      }
    }
    throw new GoogleOAuthCancelledError();
  } finally {
    try {
      if (popup && !popup.closed) popup.close();
    } catch {
      // 跨域窗口关闭异常可忽略。
    }
  }
}

export async function refreshGoogleDriveTokens(
  current: Pick<GoogleDriveTokens, 'refreshToken' | 'email'>,
  options: { readonly fetch?: typeof fetch; readonly signal?: AbortSignal } = {},
): Promise<GoogleDriveTokens> {
  const fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const cloudOrigin = resolveGoogleOAuthCloudOrigin();
  const raw = await cloudJsonRequest(
    cloudOrigin,
    '/api/oauth/v1/google/refresh',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    },
    fetchImpl,
    options.signal,
  );
  const parsed = refreshResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(localize('googleDrive.oauthExchangeFailed'));
  }
  const email = decodeEmailFromIdToken(parsed.data.idToken) ?? current.email;
  return {
    accessToken: parsed.data.accessToken,
    refreshToken: parsed.data.refreshToken ?? current.refreshToken,
    expiresAt: Date.now() + parsed.data.expiresIn * 1000,
    ...(email ? { email } : {}),
  };
}

export function createStaticGoogleDriveTokenProvider(
  initial: GoogleDriveTokens,
  options: {
    readonly fetch?: typeof fetch;
    readonly signal?: AbortSignal | (() => AbortSignal);
    readonly onTokensUpdated?: (tokens: GoogleDriveTokens) => Promise<void> | void;
  } = {},
): GoogleDriveTokenProvider {
  let current = initial;
  let inflight: { signal?: AbortSignal; promise: Promise<string> } | undefined;

  return {
    async getAccessToken(requestOptions) {
      const signal = typeof options.signal === 'function' ? options.signal() : options.signal;
      if (signal?.aborted) throw new GoogleOAuthCancelledError();
      const force = requestOptions?.forceRefresh === true;
      if (!force && current.accessToken && current.expiresAt - Date.now() > REFRESH_BUFFER_MS) {
        return current.accessToken;
      }
      if (inflight && inflight.signal === signal) return inflight.promise;
      const promise = (async () => {
        const refreshed = await refreshGoogleDriveTokens(current, {
          fetch: options.fetch,
          signal,
        });
        if (signal?.aborted) throw new GoogleOAuthCancelledError();
        current = refreshed;
        await options.onTokensUpdated?.(refreshed);
        return current.accessToken;
      })().finally(() => {
        if (inflight?.promise === promise) inflight = undefined;
      });
      inflight = { signal, promise };
      return promise;
    },
  };
}
