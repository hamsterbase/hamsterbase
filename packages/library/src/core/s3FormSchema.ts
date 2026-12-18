import { localize } from '@hamsterbase/i18n';
import { z } from 'zod';

function requiredField(label: Parameters<typeof localize>[0]) {
  return z
    .string()
    .trim()
    .min(1, {
      error: () => localize('onboarding.s3FieldRequired', { field: localize(label) }),
    });
}

export const s3FormSchema = z.object({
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
  forcePathStyle: z.boolean({ error: () => localize('error.invalidS3Configuration') }),
});

function isHttpEndpoint(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}
