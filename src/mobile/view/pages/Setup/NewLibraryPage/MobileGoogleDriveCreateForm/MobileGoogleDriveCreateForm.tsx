import { useState } from 'react';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { googleDriveCreateFormSchema } from '@/core/googleDriveFormSchema';

/** 移动端 Google Drive 新建资料库表单：仅需输入资料库名称，系统自动生成唯一标识。 */
export function MobileGoogleDriveCreateForm({
  formId,
  busy,
  onSubmit,
}: {
  readonly formId: string;
  readonly busy: boolean;
  readonly onSubmit: (submission: { readonly name: string }) => Promise<void> | void;
}) {
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string>();

  return (
    <form
      id={formId}
      className="m-section m-form-section"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const parsed = googleDriveCreateFormSchema.safeParse({ name });
        if (!parsed.success) {
          setNameError(z.flattenError(parsed.error).fieldErrors.name?.[0]);
          return;
        }
        setNameError(undefined);
        void onSubmit(parsed.data);
      }}
    >
      <div className="m-form">
        <p className="m-page-desc">{localize('googleDrive.newDescription')}</p>
        <label className="m-field">
          <span className="m-field-label">{localize('onboarding.libraryName')}</span>
          <div className={nameError ? 'm-input-box is-invalid' : 'm-input-box'}>
            <input
              type="text"
              className="m-input"
              enterKeyHint="done"
              disabled={busy}
              placeholder={localize('onboarding.namePlaceholder')}
              value={name}
              data-testid="mobile-google-drive-name"
              onChange={(event) => {
                setName(event.target.value);
                if (nameError) setNameError(undefined);
              }}
            />
          </div>
          {nameError ? (
            <p className="m-field-error" role="alert">
              {nameError}
            </p>
          ) : null}
        </label>
      </div>
    </form>
  );
}
