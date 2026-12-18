import type { MessageKey } from '@/base/locales/common/messages';
import { localize } from '@/base/locales/nls';
import type { S3StorageConnection } from '@hamsterbase/library';
import { z } from 'zod';

function requiredField(label: MessageKey) {
  return z
    .string()
    .trim()
    .min(1, {
      error: () => localize('onboarding.s3FieldRequired', { field: localize(label) }),
    });
}

function isHttpEndpoint(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export const mobileS3FormSchema = z.object({
  name: requiredField('onboarding.libraryName'),
  endpoint: requiredField('onboarding.endpoint')
    .transform((value) => value.replace(/\/$/, ''))
    .refine(isHttpEndpoint, { error: () => localize('error.invalidS3Endpoint') }),
  region: requiredField('onboarding.region'),
  bucket: requiredField('onboarding.bucket'),
  prefix: z.string().transform((value, context) => {
    const prefix = value.trim().replace(/^\/+|\/+$/g, '');
    if (!prefix) return undefined;
    if (
      prefix.includes('\\') ||
      prefix.includes('//') ||
      prefix.split('/').some((segment) => segment === '.' || segment === '..')
    ) {
      context.addIssue({
        code: 'custom',
        message: localize('error.invalidS3Prefix', { value }),
      });
      return z.NEVER;
    }
    return `${prefix}/`;
  }),
  accessKeyId: requiredField('onboarding.accessKey'),
  secretAccessKey: requiredField('onboarding.secretKey'),
  sessionToken: z.string().trim().optional(),
  forcePathStyle: z.boolean({ error: () => localize('error.invalidS3Configuration') }),
});

export type MobileS3FormValues = {
  readonly name: string;
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly prefix: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
  readonly forcePathStyle: boolean;
};

export interface MobileS3FormSubmission {
  readonly name: string;
  readonly storage: S3StorageConnection;
}

export function validateMobileS3Form(
  values: MobileS3FormValues,
):
  | { readonly ok: true; readonly data: MobileS3FormSubmission }
  | { readonly ok: false; readonly errors: Partial<Record<keyof MobileS3FormValues, string>> } {
  const result = mobileS3FormSchema.safeParse(values);
  if (!result.success) {
    const errors: Partial<Record<keyof MobileS3FormValues, string>> = {};
    for (const issue of result.error.issues) {
      const key = issue.path[0] as keyof MobileS3FormValues | undefined;
      if (key && !errors[key]) errors[key] = issue.message;
    }
    return { ok: false, errors };
  }
  const parsed = result.data;
  const displayName = parsed.prefix
    ? `${parsed.bucket}/${parsed.prefix.replace(/\/$/, '')}`
    : parsed.bucket;
  return {
    ok: true,
    data: {
      name: parsed.name,
      storage: {
        kind: 's3',
        displayName,
        config: {
          endpoint: parsed.endpoint,
          region: parsed.region,
          bucket: parsed.bucket,
          prefix: parsed.prefix,
          accessKeyId: parsed.accessKeyId,
          secretAccessKey: parsed.secretAccessKey,
          forcePathStyle: parsed.forcePathStyle,
          ...(parsed.sessionToken ? { sessionToken: parsed.sessionToken } : {}),
        },
      },
    },
  };
}
