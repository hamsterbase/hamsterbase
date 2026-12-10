import { Checkbox, Form, type FormItem } from '@hamsterbase/ui';
import { useState } from 'react';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import type { S3StorageConnection } from '@/core/storageConnection';
import { fieldStyles } from '@/initialization/view/shared/styles/fieldStyles';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { s3FormSchema } from '@/core/s3FormSchema';

export interface S3FormSubmission {
  readonly storage: S3StorageConnection;
  readonly name: string;
}

export interface S3FieldValues {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly prefix: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
  readonly forcePathStyle: boolean;
  readonly name: string;
}

const defaultValues: S3FieldValues = {
  endpoint: '',
  region: 'auto',
  bucket: '',
  prefix: 'library/',
  accessKeyId: '',
  secretAccessKey: '',
  forcePathStyle: true,
  name: '',
};

export function S3Fields({
  formId,
  busy,
  onSubmit,
  libraryName,
  initialValues,
}: {
  readonly libraryName?: string;
  readonly initialValues?: Partial<S3FieldValues>;
  readonly formId: string;
  readonly busy: boolean;
  readonly onSubmit: (submission: S3FormSubmission) => Promise<void>;
}) {
  const [values, setValues] = useState<S3FieldValues>({
    ...defaultValues,
    ...initialValues,
    name: libraryName ?? initialValues?.name ?? '',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof S3FieldValues, string[]>>>({});
  const update = (key: Exclude<keyof S3FieldValues, 'forcePathStyle'>, next: string) => {
    setValues((previous) => ({ ...previous, [key]: next }));
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: undefined }));
  };
  const credentials = {
    col: 12,
    className: fieldStyles.Input,
    autoCapitalize: 'none',
    autoCorrect: 'off',
    spellCheck: false,
    required: true,
    disabled: busy,
  } as const;
  const items: FormItem[] = [
    {
      id: 'name',
      type: 'input',
      label: localize('onboarding.libraryName'),
      value: values.name,
      error: errors.name?.[0],
      className: fieldStyles.Input,
      disabled: busy,
      required: true,
      placeholder: localize('onboarding.namePlaceholder'),
      'data-testid': desktopInitializationTestIds.s3Name,
      onChange: (next) => update('name', next),
    },
    {
      ...credentials,
      id: 'endpoint',
      type: 'input',
      label: localize('onboarding.endpoint'),
      value: values.endpoint,
      error: errors.endpoint?.[0],
      placeholder: localize('onboarding.endpointPlaceholder'),
      'data-testid': desktopInitializationTestIds.s3Endpoint,
      onChange: (next) => update('endpoint', next),
    },
    {
      ...credentials,
      id: 'region',
      type: 'input',
      label: localize('onboarding.region'),
      value: values.region,
      error: errors.region?.[0],
      placeholder: localize('onboarding.regionPlaceholder'),
      'data-testid': desktopInitializationTestIds.s3Region,
      onChange: (next) => update('region', next),
    },
    {
      ...credentials,
      id: 'bucket',
      type: 'input',
      label: localize('onboarding.bucket'),
      value: values.bucket,
      error: errors.bucket?.[0],
      placeholder: localize('onboarding.bucketPlaceholder'),
      'data-testid': desktopInitializationTestIds.s3Bucket,
      onChange: (next) => update('bucket', next),
    },
    {
      ...credentials,
      id: 'prefix',
      type: 'input',
      label: `${localize('onboarding.prefix')} · ${localize('common.optional')}`,
      value: values.prefix,
      error: errors.prefix?.[0],
      required: false,
      placeholder: localize('onboarding.prefixPlaceholder'),
      'data-testid': desktopInitializationTestIds.s3Prefix,
      onChange: (next) => update('prefix', next),
    },
    {
      ...credentials,
      id: 'accessKeyId',
      type: 'input',
      label: localize('onboarding.accessKey'),
      value: values.accessKeyId,
      error: errors.accessKeyId?.[0],
      'data-testid': desktopInitializationTestIds.s3AccessKey,
      onChange: (next) => update('accessKeyId', next),
    },
    {
      ...credentials,
      id: 'secretAccessKey',
      type: 'password',
      className: fieldStyles.SecretRow,
      label: localize('onboarding.secretKey'),
      value: values.secretAccessKey,
      error: errors.secretAccessKey?.[0],
      showLabel: localize('common.show'),
      hideLabel: localize('common.hide'),
      'data-testid': desktopInitializationTestIds.s3SecretKey,
      onChange: (next) => update('secretAccessKey', next),
    },
  ];

  const hasNameField = libraryName === undefined;
  if (!hasNameField) items.shift();
  return (
    <div className={onboardingStyles.Form}>
      <Form
        id={formId}
        className={cx(onboardingStyles.S3Form, hasNameField && onboardingStyles.S3FormWithName)}
        aria-label={localize('onboarding.credentialsStep')}
        items={items}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          const parsed = s3FormSchema.safeParse(values);
          if (!parsed.success) {
            setErrors(z.flattenError(parsed.error).fieldErrors);
            return;
          }
          const { name, ...parsedConfig } = parsed.data;
          const keepSessionToken =
            initialValues?.sessionToken &&
            parsedConfig.accessKeyId === initialValues.accessKeyId &&
            parsedConfig.secretAccessKey === initialValues.secretAccessKey;
          const config = keepSessionToken
            ? { ...parsedConfig, sessionToken: initialValues.sessionToken }
            : parsedConfig;
          const { bucket, prefix } = config;
          setErrors({});
          void onSubmit({
            storage: {
              kind: 's3',
              displayName: prefix ? `${bucket}/${prefix.slice(0, -1)}` : bucket,
              config,
            },
            name,
          });
        }}
      />
      <label className={fieldStyles.CheckboxRow}>
        <Checkbox
          form={formId}
          checked={values.forcePathStyle}
          disabled={busy}
          className={fieldStyles.Checkbox}
          data-testid={desktopInitializationTestIds.s3ForcePathStyle}
          onChange={(event) => {
            const forcePathStyle = event.target.checked;
            setValues((previous) => ({ ...previous, forcePathStyle }));
          }}
        />
        <span className={fieldStyles.CheckboxBody}>
          <span className={fieldStyles.CheckboxLabel}>{localize('onboarding.pathStyle')}</span>
          <span className={fieldStyles.CheckboxDescription}>
            {localize('onboarding.pathStyleDescription')}
          </span>
        </span>
      </label>
    </div>
  );
}
