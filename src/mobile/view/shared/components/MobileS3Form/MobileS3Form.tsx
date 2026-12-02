import { Eye, EyeOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { localize } from '@/base/locales/nls';
import {
  validateMobileS3Form,
  type MobileS3FormSubmission,
  type MobileS3FormValues,
} from '@/mobile/services/setup/mobileS3FormSchema';
import { MobileSwitch } from '../MobileSwitch/MobileSwitch';

export interface MobileS3FormProps {
  readonly sessionToken?: boolean;
  readonly initialValues?: MobileS3FormValues;
  readonly formId: string;
  readonly busy: boolean;
  readonly onSubmit: (submission: MobileS3FormSubmission) => void | Promise<void>;
}

const INITIAL_VALUES: MobileS3FormValues = {
  name: '',
  endpoint: '',
  region: '',
  bucket: '',
  // 与桌面端默认前缀一致，保留默认值即可连接桌面端默认创建的资料库。
  prefix: 'library/',
  accessKeyId: '',
  secretAccessKey: '',
  forcePathStyle: true,
};

/** 移动端 S3 连接表单：无外框轻底色输入框排版与 16px 输入字号，避免 iOS 自动缩放。 */
export function MobileS3Form({
  formId,
  busy,
  onSubmit,
  sessionToken,
  initialValues = INITIAL_VALUES,
}: MobileS3FormProps) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<Partial<Record<keyof MobileS3FormValues, string>>>({});
  const [showSecret, setShowSecret] = useState(false);

  const update = <K extends keyof MobileS3FormValues>(key: K, value: MobileS3FormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validated = validateMobileS3Form(values);
    if (!validated.ok) {
      setErrors(validated.errors);
      return;
    }
    setErrors({});
    void onSubmit(validated.data);
  };

  return (
    <form id={formId} noValidate onSubmit={handleSubmit}>
      <div className="m-form">
        <label className="m-field">
          <span className="m-field-label">{localize('onboarding.libraryName')}</span>
          <div className={errors.name ? 'm-input-box is-invalid' : 'm-input-box'}>
            <input
              className="m-input"
              type="text"
              disabled={busy}
              placeholder={localize('onboarding.namePlaceholder')}
              value={values.name}
              data-testid="mobile-s3-name"
              onChange={(event) => update('name', event.target.value)}
            />
          </div>
          {errors.name ? (
            <p className="m-field-error" role="alert">
              {errors.name}
            </p>
          ) : null}
        </label>

        <label className="m-field">
          <span className="m-field-label">{localize('onboarding.endpoint')}</span>
          <div className={errors.endpoint ? 'm-input-box is-invalid' : 'm-input-box'}>
            <input
              className="m-input"
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              placeholder={localize('onboarding.endpointPlaceholder')}
              value={values.endpoint}
              data-testid="mobile-s3-endpoint"
              onChange={(event) => update('endpoint', event.target.value)}
            />
          </div>
          {errors.endpoint ? (
            <p className="m-field-error" role="alert">
              {errors.endpoint}
            </p>
          ) : null}
        </label>

        <label className="m-field">
          <span className="m-field-label">{localize('onboarding.region')}</span>
          <div className={errors.region ? 'm-input-box is-invalid' : 'm-input-box'}>
            <input
              className="m-input"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              placeholder={localize('onboarding.regionPlaceholder')}
              value={values.region}
              data-testid="mobile-s3-region"
              onChange={(event) => update('region', event.target.value)}
            />
          </div>
          {errors.region ? (
            <p className="m-field-error" role="alert">
              {errors.region}
            </p>
          ) : null}
        </label>

        <label className="m-field">
          <span className="m-field-label">{localize('onboarding.bucket')}</span>
          <div className={errors.bucket ? 'm-input-box is-invalid' : 'm-input-box'}>
            <input
              className="m-input"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              placeholder={localize('onboarding.bucketPlaceholder')}
              value={values.bucket}
              data-testid="mobile-s3-bucket"
              onChange={(event) => update('bucket', event.target.value)}
            />
          </div>
          {errors.bucket ? (
            <p className="m-field-error" role="alert">
              {errors.bucket}
            </p>
          ) : null}
        </label>

        <label className="m-field">
          <span className="m-field-label">
            {localize('onboarding.prefix')} ({localize('common.optional')})
          </span>
          <div className={errors.prefix ? 'm-input-box is-invalid' : 'm-input-box'}>
            <input
              className="m-input"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              placeholder={localize('onboarding.prefixPlaceholder')}
              value={values.prefix}
              data-testid="mobile-s3-prefix"
              onChange={(event) => update('prefix', event.target.value)}
            />
          </div>
          {errors.prefix ? (
            <p className="m-field-error" role="alert">
              {errors.prefix}
            </p>
          ) : null}
        </label>

        <label className="m-field">
          <span className="m-field-label">{localize('onboarding.accessKey')}</span>
          <div className={errors.accessKeyId ? 'm-input-box is-invalid' : 'm-input-box'}>
            <input
              className="m-input m-mono"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              value={values.accessKeyId}
              data-testid="mobile-s3-access-key"
              onChange={(event) => update('accessKeyId', event.target.value)}
            />
          </div>
          {errors.accessKeyId ? (
            <p className="m-field-error" role="alert">
              {errors.accessKeyId}
            </p>
          ) : null}
        </label>

        <div className="m-field">
          <span className="m-field-label">{localize('onboarding.secretKey')}</span>
          <div className={errors.secretAccessKey ? 'm-input-box is-invalid' : 'm-input-box'}>
            <input
              className="m-input m-mono"
              type={showSecret ? 'text' : 'password'}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              aria-label={localize('onboarding.secretKey')}
              value={values.secretAccessKey}
              data-testid="mobile-s3-secret-key"
              onChange={(event) => update('secretAccessKey', event.target.value)}
            />
            <button
              type="button"
              className="m-copy"
              aria-label={localize(showSecret ? 'common.hide' : 'common.show')}
              onClick={() => setShowSecret((prev) => !prev)}
            >
              {showSecret ? (
                <EyeOff aria-hidden size={18} strokeWidth={1.7} />
              ) : (
                <Eye aria-hidden size={18} strokeWidth={1.7} />
              )}
            </button>
          </div>
          {errors.secretAccessKey ? (
            <p className="m-field-error" role="alert">
              {errors.secretAccessKey}
            </p>
          ) : null}
        </div>

        {sessionToken && (
          <label className="m-field">
            <span className="m-field-label">{localize('mobile.sessionToken')}</span>
            <div className="m-input-box">
              <input
                className="m-input m-mono"
                type="password"
                autoComplete="off"
                disabled={busy}
                value={values.sessionToken ?? ''}
                onChange={(event) => update('sessionToken', event.target.value)}
              />
            </div>
          </label>
        )}
        <div className="m-field-toggle">
          <div className="m-nav-row-body">
            <div className="m-nav-row-title">{localize('onboarding.pathStyle')}</div>
            <div className="m-nav-row-subtitle is-wrap">
              {localize('mobile.pathStyleDescription')}
            </div>
          </div>
          <MobileSwitch
            checked={values.forcePathStyle}
            disabled={busy}
            label={localize('onboarding.pathStyle')}
            testId="mobile-s3-path-style"
            onChange={(next) => update('forcePathStyle', next)}
          />
        </div>
      </div>
    </form>
  );
}
