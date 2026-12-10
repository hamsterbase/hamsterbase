import { useId, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@/base/utils/error';
import { googleDriveCreateFormSchema } from '@/core/googleDriveFormSchema';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { MOBILE_SETTINGS_LIBRARY_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { ILibraryService } from '@/services/library/common/libraryService';

/** 移动端资料库改名三级页：编辑资料库本地名称，保存后返回资料库设置页。 */
export function LibraryNamePage() {
  const { storage } = useService(IMobileHostService);
  const toast = useService(IMobileToastService);
  const libraryService = useService(ILibraryService);
  const navigate = useNavigate();
  const formId = useId();
  useWatchEvent(storage?.onDidChange);

  const initialName = storage?.libraryName ?? '';
  const [editedName, setEditedName] = useState<string>();
  const [fieldError, setFieldError] = useState<string>();
  const [submitError, setSubmitError] = useState<string>();
  const [saving, setSaving] = useState(false);

  if (!storage?.renameLibrary) {
    return <Navigate replace to={MOBILE_SETTINGS_LIBRARY_PATH} />;
  }

  const name = editedName ?? initialName;
  const unchanged = name.trim() === initialName.trim();

  const returnToLibrarySettings = () => {
    const index: unknown = window.history.state?.idx;
    if (typeof index === 'number' && index > 0) void navigate(-1);
    else void navigate(MOBILE_SETTINGS_LIBRARY_PATH, { replace: true });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const parsed = googleDriveCreateFormSchema.safeParse({ name });
    if (!parsed.success) {
      setFieldError(z.flattenError(parsed.error).fieldErrors.name?.[0]);
      return;
    }
    if (parsed.data.name === initialName.trim()) {
      returnToLibrarySettings();
      return;
    }
    setFieldError(undefined);
    setSubmitError(undefined);
    setSaving(true);
    try {
      await storage.renameLibrary!(parsed.data.name);
      libraryService.updateLibraryName?.(parsed.data.name);
      toast.show({
        variant: 'success',
        message: localize('googleDrive.settingsNameSaved'),
      });
      returnToLibrarySettings();
    } catch (cause) {
      setSubmitError(errorMessage(cause));
      setSaving(false);
    }
  };

  return (
    <main className="m-page has-bottom-bar" data-testid="mobile-library-name-page">
      <MobileTopBar
        backTo={MOBILE_SETTINGS_LIBRARY_PATH}
        backDisabled={saving}
        title={localize('googleDrive.settingsLocalName')}
      />

      <section className="m-section m-form-section">
        <form
          id={formId}
          className="m-form"
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
        >
          <label className="m-field">
            <span className="m-field-label">{localize('googleDrive.localNameLabel')}</span>
            <div className={fieldError ? 'm-input-box is-invalid' : 'm-input-box'}>
              <input
                type="text"
                className="m-input"
                autoFocus
                enterKeyHint="done"
                disabled={saving}
                placeholder={localize('onboarding.namePlaceholder')}
                value={name}
                data-testid="mobile-library-rename-input"
                onChange={(event) => {
                  setEditedName(event.target.value);
                  if (fieldError) setFieldError(undefined);
                  if (submitError) setSubmitError(undefined);
                }}
              />
            </div>
            {fieldError ? (
              <p className="m-field-error" role="alert">
                {fieldError}
              </p>
            ) : null}
          </label>

          {submitError ? (
            <div className="m-error-box" role="alert">
              {submitError}
            </div>
          ) : null}
        </form>
      </section>

      <div className="m-bottom-bar">
        <button
          type="submit"
          form={formId}
          disabled={saving || unchanged}
          className="m-float-action is-solid is-full"
          data-testid="mobile-library-rename-save"
        >
          {localize('common.save')}
        </button>
      </div>
    </main>
  );
}
