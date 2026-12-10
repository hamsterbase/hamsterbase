import { encode } from 'uqr';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { parseRecoveryPhrase } from './recoveryPhrase';
import { s3ConnectionConfigSchema } from './s3ConnectionConfigSchema';

const payload = z.object({
  type: z.literal('hamsterbase-library'),
  version: z.literal(1),
  name: z.string().trim().min(1),
  config: s3ConnectionConfigSchema,
  recoveryPhrase: z.string(),
});

export type LibraryConnection = Omit<z.infer<typeof payload>, 'type' | 'version'>;
export type LibraryConnectionQr = readonly (readonly boolean[])[];

export function serializeLibraryConnection(connection: LibraryConnection): string {
  const result = payload.safeParse({ ...connection, type: 'hamsterbase-library', version: 1 });
  if (result.success) {
    return JSON.stringify(result.data);
  }
  throw new Error(localize('libraryConnectionQr.generateFailed'));
}

export function encodeLibraryConnectionQr(connection: LibraryConnection): LibraryConnectionQr {
  try {
    return encode(serializeLibraryConnection(connection), {
      ecc: 'L',
      boostEcc: true,
      border: 4,
    }).data;
  } catch {
    // 编码失败时统一提示，避免将凭据作为错误详情跨进程或写入日志。
  }
  throw new Error(localize('libraryConnectionQr.generateFailed'));
}

export function parseLibraryConnectionQr(value: string): LibraryConnection | undefined {
  let data: unknown;
  try {
    data = JSON.parse(value);
  } catch {
    return undefined;
  }
  const result = payload.safeParse(data);
  if (!result.success) return undefined;
  const { name, config, recoveryPhrase } = result.data;
  const phrase = parseRecoveryPhrase(recoveryPhrase);
  if (phrase) return { name, config, recoveryPhrase: phrase };
}
