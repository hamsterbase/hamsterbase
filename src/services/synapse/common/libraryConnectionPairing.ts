import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { createTimeoutSignal } from '@/base/utils/abortSignal';
import {
  parseLibraryConnectionQr,
  serializeLibraryConnection,
  type LibraryConnection,
} from '@/core/libraryConnectionQr';

const PAIR_POLL_INTERVAL_MS = 1200;
const PAIR_REQUEST_TIMEOUT_MS = 15_000;
const MAX_VERIFY_ATTEMPTS = 3;

const PAIR_SALT_PREFIX = new TextEncoder().encode('hamsterbase-pair-v1:');
const PAIR_AES_INFO = new TextEncoder().encode('aes-gcm-key');
const PAIR_VERIFY_INFO = new TextEncoder().encode('verify-code');

const initResponseSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
  token: z.string().min(1),
  expiresAt: z.number(),
});

const joinResponseSchema = z.object({
  token: z.string().min(1),
  peerPublicKey: z.string().min(1),
  expiresAt: z.number(),
});

const statusValueSchema = z.enum(['waiting', 'joined', 'ready', 'done', 'cancelled']);

const statusResponseSchema = z.object({
  status: statusValueSchema,
  expiresAt: z.number(),
});

const pullResponseSchema = z.object({
  status: statusValueSchema,
  expiresAt: z.number(),
  peerPublicKey: z.string().min(1).optional(),
  ciphertext: z.string().min(1).optional(),
  iv: z.string().min(1).optional(),
});

export type PairApiOriginOverride = {
  readonly pairApiOrigin?: string;
};

export interface PairingRequestOptions {
  readonly fetch?: typeof fetch;
  readonly origin?: string;
  readonly pollIntervalMs?: number;
}

class PairApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly status?: number,
    readonly transient = false,
  ) {
    super(message);
  }
}

export function resolvePairApiOrigin(explicitOrigin?: string): string {
  if (explicitOrigin?.trim()) {
    return explicitOrigin.trim().replace(/\/+$/, '');
  }
  const runtimeOverride = (
    globalThis as { hamsterbasePairConfig?: PairApiOriginOverride }
  ).hamsterbasePairConfig?.pairApiOrigin?.trim();
  if (runtimeOverride) {
    return runtimeOverride.replace(/\/+$/, '');
  }
  const viteEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const envOrigin = (
    viteEnv?.VITE_HAMSTERBASE_PAIR_ORIGIN ?? viteEnv?.VITE_HAMSTERBASE_CLOUD_ORIGIN
  )?.trim();
  if (envOrigin) {
    return envOrigin.replace(/\/+$/, '');
  }
  return 'https://cloud.hamsterbase.com';
}

function toBase64Url(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function concatBytes(...chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((sum, item) => sum + item.byteLength, 0);
  const buffer = new ArrayBuffer(total);
  const merged = new Uint8Array(buffer);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(localize('libraryConnectionPair.cryptoUnavailable'));
  }
  return subtle;
}

async function generatePairKeyPair(): Promise<{
  readonly privateKey: CryptoKey;
  readonly publicKey: string;
}> {
  const subtle = getSubtleCrypto();
  try {
    const keyPair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
      'deriveBits',
    ]);
    const rawPublicKey = await subtle.exportKey('raw', keyPair.publicKey);
    return {
      privateKey: keyPair.privateKey,
      publicKey: toBase64Url(rawPublicKey),
    };
  } catch {
    throw new Error(localize('libraryConnectionPair.cryptoUnavailable'));
  }
}

interface DerivedPairSecrets {
  readonly aesKey: CryptoKey;
  readonly verifyCode: string;
  readonly aad: Uint8Array<ArrayBuffer>;
}

async function derivePairSecrets(
  myPrivateKey: CryptoKey,
  peerPublicKeyB64: string,
  senderPublicKeyB64: string,
  receiverPublicKeyB64: string,
): Promise<DerivedPairSecrets> {
  const subtle = getSubtleCrypto();
  const peerKey = await subtle.importKey(
    'raw',
    fromBase64Url(peerPublicKeyB64),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const sharedBits = await subtle.deriveBits({ name: 'ECDH', public: peerKey }, myPrivateKey, 256);
  const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);
  const salt = concatBytes(
    PAIR_SALT_PREFIX,
    fromBase64Url(senderPublicKeyB64),
    fromBase64Url(receiverPublicKeyB64),
  );
  const aesKey = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: PAIR_AES_INFO },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const verifyBits = await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: PAIR_VERIFY_INFO },
    hkdfKey,
    32,
  );
  const verifyNumber = new DataView(verifyBits).getUint32(0, false) % 10000;
  const verifyCode = String(verifyNumber).padStart(4, '0');
  const aadDigest = await subtle.digest('SHA-256', salt);
  return {
    aesKey,
    verifyCode,
    aad: new Uint8Array(aadDigest),
  };
}

async function encryptConnection(
  secrets: DerivedPairSecrets,
  connection: LibraryConnection,
): Promise<{ readonly ciphertext: string; readonly iv: string }> {
  const subtle = getSubtleCrypto();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(serializeLibraryConnection(connection));
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: secrets.aad },
    secrets.aesKey,
    plaintext,
  );
  return {
    ciphertext: toBase64Url(encrypted),
    iv: toBase64Url(iv),
  };
}

async function decryptConnection(
  secrets: DerivedPairSecrets,
  ivB64: string,
  ciphertextB64: string,
): Promise<LibraryConnection> {
  const subtle = getSubtleCrypto();
  const decrypted = await subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64Url(ivB64), additionalData: secrets.aad },
    secrets.aesKey,
    fromBase64Url(ciphertextB64),
  );
  const connection = parseLibraryConnectionQr(new TextDecoder().decode(decrypted));
  if (!connection) {
    throw new Error(localize('libraryConnectionPair.failed'));
  }
  return connection;
}

async function pairRequest(
  origin: string,
  path: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = createTimeoutSignal(PAIR_REQUEST_TIMEOUT_MS, signal);
  try {
    let response: Response;
    try {
      response = await fetchImpl(origin + path, {
        ...init,
        cache: 'no-store',
        credentials: 'omit',
        signal: timeout.signal,
      });
    } catch {
      if (signal?.aborted) {
        throw new PairApiError('', 'ABORTED', undefined, false);
      }
      throw new PairApiError(
        localize('libraryConnectionPair.networkError'),
        'NETWORK',
        undefined,
        true,
      );
    }

    const payload = (await response.json().catch(() => undefined)) as
      | {
          readonly data?: unknown;
          readonly error?: { readonly code?: string | number };
        }
      | undefined;
    const rawCode = payload?.error?.code;
    const code = typeof rawCode === 'string' ? rawCode : undefined;

    if (code === 'E06C001') {
      throw new PairApiError(localize('libraryConnectionPair.codeInvalid'), code, response.status);
    }
    if (code === 'E06C002' || response.status === 401) {
      throw new PairApiError(localize('libraryConnectionPair.expired'), code, response.status);
    }
    if (response.status >= 500) {
      throw new PairApiError(
        localize('libraryConnectionPair.networkError'),
        code,
        response.status,
        true,
      );
    }
    if (!response.ok || payload?.error) {
      throw new PairApiError(localize('libraryConnectionPair.failed'), code, response.status);
    }
    return payload?.data;
  } finally {
    timeout.dispose();
  }
}

function waitPollDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        cleanup();
        resolve();
      }
    };
    const onAbort = () => {
      cleanup();
      resolve();
    };
    const timer = globalThis.setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const cleanup = () => {
      globalThis.clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
  });
}

export type SenderPairingState =
  | { readonly phase: 'loading' }
  | { readonly phase: 'waiting'; readonly code: string; readonly expiresAt: number }
  | {
      readonly phase: 'verify';
      readonly remainingAttempts: number;
      readonly error?: string;
    }
  | { readonly phase: 'sending' }
  | { readonly phase: 'sent' }
  | { readonly phase: 'done' }
  | { readonly phase: 'cancelled'; readonly reason: string }
  | { readonly phase: 'expired' }
  | { readonly phase: 'failed'; readonly message: string };

export interface SenderPairingController {
  submitVerifyCode(code: string): Promise<void>;
  cancel(): void;
  dispose(): void;
}

function cancelPairToken(
  origin: string,
  activeToken: string | undefined,
  fetchImpl: typeof fetch,
): void {
  if (!activeToken) return;
  void pairRequest(
    origin,
    '/api/pair/v1/push',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`,
      },
      body: JSON.stringify({ action: 'cancel' }),
    },
    fetchImpl,
  ).catch(() => undefined);
}

async function sendAckBestEffort(
  origin: string,
  ackToken: string | undefined,
  fetchImpl: typeof fetch,
): Promise<void> {
  if (!ackToken) return;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await pairRequest(
        origin,
        '/api/pair/v1/push',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ackToken}`,
          },
          body: JSON.stringify({ action: 'ack' }),
        },
        fetchImpl,
      );
      return;
    } catch (cause) {
      if (!(cause instanceof PairApiError && cause.transient && attempt < 2)) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
}

export function startSenderPairing(
  loadConnection: () => Promise<LibraryConnection>,
  onState: (state: SenderPairingState) => void,
  options: PairingRequestOptions = {},
): SenderPairingController {
  const fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const origin = resolvePairApiOrigin(options.origin);
  const pollIntervalMs = options.pollIntervalMs ?? PAIR_POLL_INTERVAL_MS;
  const controller = new AbortController();

  let token: string | undefined;
  let expiresAt = 0;
  let secrets: DerivedPairSecrets | undefined;
  let cachedEncrypted: { readonly ciphertext: string; readonly iv: string } | undefined;
  let remainingAttempts = MAX_VERIFY_ATTEMPTS;
  let closed = false;
  let submitting = false;
  let verifyReady = false;
  let payloadUploaded = false;

  const emit = (next: SenderPairingState) => {
    if (!closed) onState(next);
  };

  const sendCancelBestEffort = () => {
    const activeToken = token;
    token = undefined;
    cancelPairToken(origin, activeToken, fetchImpl);
  };

  const terminate = (state: SenderPairingState, notifyRemote = false) => {
    if (closed) return;
    emit(state);
    closed = true;
    controller.abort();
    secrets = undefined;
    cachedEncrypted = undefined;
    if (notifyRemote) sendCancelBestEffort();
    else token = undefined;
  };

  void (async () => {
    emit({ phase: 'loading' });
    try {
      const keyPair = await generatePairKeyPair();
      if (controller.signal.aborted) return;

      const rawInit = await pairRequest(
        origin,
        '/api/pair/v1/push',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'init', publicKey: keyPair.publicKey }),
        },
        fetchImpl,
        controller.signal,
      );
      const parsedInit = initResponseSchema.safeParse(rawInit);
      if (!parsedInit.success) {
        terminate({ phase: 'failed', message: localize('libraryConnectionPair.failed') });
        return;
      }

      token = parsedInit.data.token;
      expiresAt = parsedInit.data.expiresAt;
      emit({
        phase: 'waiting',
        code: parsedInit.data.code,
        expiresAt,
      });

      while (!controller.signal.aborted && !closed) {
        await waitPollDelay(pollIntervalMs, controller.signal);
        if (controller.signal.aborted || closed || !token) return;

        let rawPull: unknown;
        try {
          rawPull = await pairRequest(
            origin,
            '/api/pair/v1/pull',
            {
              method: 'GET',
              headers: { Authorization: `Bearer ${token}` },
            },
            fetchImpl,
            controller.signal,
          );
        } catch (cause) {
          if (controller.signal.aborted || closed) return;
          if (cause instanceof PairApiError && cause.transient) {
            if (Date.now() >= expiresAt) {
              terminate({ phase: 'expired' });
              return;
            }
            continue;
          }
          if (cause instanceof PairApiError && cause.code === 'E06C002') {
            terminate({ phase: 'expired' });
            return;
          }
          terminate({
            phase: 'failed',
            message:
              cause instanceof Error ? cause.message : localize('libraryConnectionPair.failed'),
          });
          return;
        }

        const pulled = pullResponseSchema.safeParse(rawPull);
        if (!pulled.success) {
          terminate({ phase: 'failed', message: localize('libraryConnectionPair.failed') });
          return;
        }

        const { status, peerPublicKey } = pulled.data;
        expiresAt = pulled.data.expiresAt;
        if (status === 'cancelled') {
          terminate({ phase: 'cancelled', reason: localize('libraryConnectionPair.cancelled') });
          return;
        }
        if (status === 'done') {
          terminate({ phase: 'done' });
          return;
        }
        if (status === 'joined' && peerPublicKey && !verifyReady) {
          try {
            secrets = await derivePairSecrets(
              keyPair.privateKey,
              peerPublicKey,
              keyPair.publicKey,
              peerPublicKey,
            );
            verifyReady = true;
            emit({ phase: 'verify', remainingAttempts });
          } catch {
            terminate({ phase: 'failed', message: localize('libraryConnectionPair.failed') }, true);
            return;
          }
        }
      }
    } catch (cause) {
      if (controller.signal.aborted || closed) return;
      terminate({
        phase: 'failed',
        message: cause instanceof Error ? cause.message : localize('libraryConnectionPair.failed'),
      });
    }
  })();

  return {
    async submitVerifyCode(rawInput: string) {
      if (closed || submitting || !verifyReady || !secrets || !token) return;
      const digits = rawInput.replace(/\D/g, '');
      if (digits.length !== 4) {
        emit({
          phase: 'verify',
          remainingAttempts,
          error: localize('libraryConnectionPair.verifyFormatInvalid'),
        });
        return;
      }

      if (digits !== secrets.verifyCode) {
        remainingAttempts -= 1;
        if (remainingAttempts <= 0) {
          terminate(
            {
              phase: 'cancelled',
              reason: localize('libraryConnectionPair.verifyFailedCancel'),
            },
            true,
          );
          return;
        }
        emit({
          phase: 'verify',
          remainingAttempts,
          error: localize('libraryConnectionPair.verifyMismatch', {
            remaining: remainingAttempts,
          }),
        });
        return;
      }

      submitting = true;
      emit({ phase: 'sending' });
      try {
        if (!cachedEncrypted) {
          const connection = await loadConnection();
          if (closed || !secrets) return;
          cachedEncrypted = await encryptConnection(secrets, connection);
        }

        let lastError: unknown;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (closed || !token) return;
          try {
            const rawStatus = await pairRequest(
              origin,
              '/api/pair/v1/push',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                  action: 'payload',
                  ciphertext: cachedEncrypted.ciphertext,
                  iv: cachedEncrypted.iv,
                }),
              },
              fetchImpl,
              controller.signal,
            );
            const parsedStatus = statusResponseSchema.safeParse(rawStatus);
            if (!parsedStatus.success) {
              throw new Error(localize('libraryConnectionPair.failed'));
            }
            expiresAt = parsedStatus.data.expiresAt;
            payloadUploaded = true;
            if (parsedStatus.data.status === 'done') {
              terminate({ phase: 'done' });
            } else {
              emit({ phase: 'sent' });
            }
            return;
          } catch (cause) {
            lastError = cause;
            if (cause instanceof PairApiError && cause.transient && attempt === 0) {
              continue;
            }
            throw cause;
          }
        }
        throw lastError;
      } catch (cause) {
        if (closed) return;
        if (cause instanceof PairApiError && cause.code === 'E06C002') {
          terminate({ phase: 'expired' });
          return;
        }
        submitting = false;
        emit({
          phase: 'verify',
          remainingAttempts,
          error: cause instanceof Error ? cause.message : localize('libraryConnectionPair.failed'),
        });
      }
    },

    cancel() {
      terminate({ phase: 'cancelled', reason: localize('libraryConnectionPair.cancelled') }, true);
    },

    dispose() {
      if (closed) return;
      closed = true;
      controller.abort();
      secrets = undefined;
      cachedEncrypted = undefined;
      // 密文已上传成功时仅停本地轮询，不向服务端发 cancel，避免撤回新设备尚未拉取的密文。
      if (payloadUploaded) {
        token = undefined;
        return;
      }
      sendCancelBestEffort();
    },
  };
}

export type ReceiverPairingState =
  | { readonly phase: 'joining' }
  | { readonly phase: 'join_failed'; readonly message: string }
  | { readonly phase: 'waiting_sender'; readonly verifyCode: string; readonly expiresAt: number }
  | { readonly phase: 'decrypting' }
  | { readonly phase: 'received'; readonly connection: LibraryConnection }
  | { readonly phase: 'expired' }
  | { readonly phase: 'cancelled'; readonly reason: string }
  | { readonly phase: 'failed'; readonly message: string };

export interface ReceiverPairingController {
  cancel(): void;
  dispose(): void;
}

export function startReceiverPairing(
  rawCode: string,
  onState: (state: ReceiverPairingState) => void,
  options: PairingRequestOptions = {},
): ReceiverPairingController {
  const fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const origin = resolvePairApiOrigin(options.origin);
  const pollIntervalMs = options.pollIntervalMs ?? PAIR_POLL_INTERVAL_MS;
  const controller = new AbortController();

  let token: string | undefined;
  let expiresAt = 0;
  let closed = false;

  const emit = (next: ReceiverPairingState) => {
    if (!closed) onState(next);
  };

  const sendCancelBestEffort = () => {
    const activeToken = token;
    token = undefined;
    cancelPairToken(origin, activeToken, fetchImpl);
  };

  const terminate = (state: ReceiverPairingState, notifyRemote = false) => {
    if (closed) return;
    emit(state);
    closed = true;
    controller.abort();
    if (notifyRemote) sendCancelBestEffort();
    else token = undefined;
  };

  void (async () => {
    const code = rawCode.replace(/\D/g, '');
    if (code.length !== 6) {
      terminate({
        phase: 'join_failed',
        message: localize('libraryConnectionPair.codeFormatInvalid'),
      });
      return;
    }

    emit({ phase: 'joining' });
    try {
      const keyPair = await generatePairKeyPair();
      if (controller.signal.aborted) return;

      const rawJoin = await pairRequest(
        origin,
        '/api/pair/v1/push',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'join', code, publicKey: keyPair.publicKey }),
        },
        fetchImpl,
        controller.signal,
      );
      const parsedJoin = joinResponseSchema.safeParse(rawJoin);
      if (!parsedJoin.success) {
        terminate({ phase: 'join_failed', message: localize('libraryConnectionPair.failed') });
        return;
      }

      token = parsedJoin.data.token;
      expiresAt = parsedJoin.data.expiresAt;
      const secrets = await derivePairSecrets(
        keyPair.privateKey,
        parsedJoin.data.peerPublicKey,
        parsedJoin.data.peerPublicKey,
        keyPair.publicKey,
      );
      if (controller.signal.aborted || closed) return;

      emit({
        phase: 'waiting_sender',
        verifyCode: secrets.verifyCode,
        expiresAt,
      });

      while (!controller.signal.aborted && !closed) {
        await waitPollDelay(pollIntervalMs, controller.signal);
        if (controller.signal.aborted || closed || !token) return;

        let rawPull: unknown;
        try {
          rawPull = await pairRequest(
            origin,
            '/api/pair/v1/pull',
            {
              method: 'GET',
              headers: { Authorization: `Bearer ${token}` },
            },
            fetchImpl,
            controller.signal,
          );
        } catch (cause) {
          if (controller.signal.aborted || closed) return;
          if (cause instanceof PairApiError && cause.transient) {
            if (Date.now() >= expiresAt) {
              terminate({ phase: 'expired' });
              return;
            }
            continue;
          }
          if (cause instanceof PairApiError && cause.code === 'E06C002') {
            terminate({ phase: 'expired' });
            return;
          }
          terminate({
            phase: 'failed',
            message:
              cause instanceof Error ? cause.message : localize('libraryConnectionPair.failed'),
          });
          return;
        }

        const pulled = pullResponseSchema.safeParse(rawPull);
        if (!pulled.success) {
          terminate({ phase: 'failed', message: localize('libraryConnectionPair.failed') });
          return;
        }

        const { status, ciphertext, iv } = pulled.data;
        expiresAt = pulled.data.expiresAt;
        if (status === 'cancelled') {
          terminate({ phase: 'cancelled', reason: localize('libraryConnectionPair.cancelled') });
          return;
        }
        if (status === 'ready' && ciphertext && iv) {
          emit({ phase: 'decrypting' });
          let connection: LibraryConnection;
          try {
            connection = await decryptConnection(secrets, iv, ciphertext);
          } catch {
            terminate({ phase: 'failed', message: localize('libraryConnectionPair.failed') }, true);
            return;
          }

          // 解密与载荷校验通过后立即预填表单，后台独立完成 ack 重试以清除服务端密文。
          const ackToken = token;
          token = undefined;
          void sendAckBestEffort(origin, ackToken, fetchImpl);

          terminate({ phase: 'received', connection });
          return;
        }
      }
    } catch (cause) {
      if (controller.signal.aborted || closed) return;
      terminate({
        phase: token ? 'failed' : 'join_failed',
        message: cause instanceof Error ? cause.message : localize('libraryConnectionPair.failed'),
      });
    }
  })();

  return {
    cancel() {
      terminate({ phase: 'cancelled', reason: localize('libraryConnectionPair.cancelled') }, true);
    },

    dispose() {
      if (closed) return;
      closed = true;
      controller.abort();
      sendCancelBestEffort();
    },
  };
}
