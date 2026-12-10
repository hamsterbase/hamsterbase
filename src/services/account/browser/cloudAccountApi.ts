import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { createTimeoutSignal } from '@/base/utils/abortSignal';
import type { AccountAction } from '../common/accountService';

const tokenSchema = z.object({
  session: z.string().min(1),
  accountId: z.string().min(1).optional(),
});
const profileSchema = z.object({
  account: z.string().min(1),
  accountId: z.string().min(1),
  allProductsUnlocked: z
    .unknown()
    .optional()
    .transform((value) => value === true),
});

export class SessionExpiredError extends Error {
  constructor() {
    super(localize('account.sessionExpired'));
  }
}

export async function authenticate(action: AccountAction, account: string, password: string) {
  const data = await request(action === 'login' ? '/login' : '', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, password: bytesToHex(sha256(utf8ToBytes(password))) }),
  });
  const token = tokenSchema.safeParse(data);
  if (!token.success) throw new Error(localize('account.requestFailed'));
  return token.data;
}

export async function fetchProfile(session: string) {
  const data = await request('', { headers: { Authorization: session } });
  const profile = profileSchema.safeParse(data);
  if (!profile.success) throw new Error(localize('account.requestFailed'));
  return profile.data;
}

export function endSession(session: string) {
  return request('/logout', { method: 'POST', headers: { Authorization: session } });
}

async function request(path: string, options: RequestInit): Promise<unknown> {
  const origin = location.hostname.endsWith('.kdtech.site')
    ? 'https://cloud.kdtech.site'
    : 'https://cloud.hamsterbase.com';
  const timeout = createTimeoutSignal(15000);
  try {
    let response: Response;
    try {
      response = await fetch(origin + '/api/account/v1/account' + path, {
        ...options,
        cache: 'no-store',
        credentials: 'omit',
        signal: timeout.signal,
      });
    } catch (cause) {
      throw new Error(localize('account.networkError'), { cause });
    }
    const payload = await response.json().catch(() => undefined);
    const code = payload?.error?.code;
    if (
      code === 'E01C003' ||
      (response.status === 401 && new Headers(options.headers).has('Authorization'))
    )
      throw new SessionExpiredError();
    if (code === 'E01C001') throw new Error(localize('account.wrongCredentials'));
    if (code === 'E01C002') throw new Error(localize('account.alreadyExists'));
    if (!response.ok || payload?.error) throw new Error(localize('account.requestFailed'));
    return payload?.data;
  } finally {
    timeout.dispose();
  }
}
