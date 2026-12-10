import { Check, Cloud, LogIn } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import {
  formatGoogleDriveRestoreSubtitle,
  googleDriveRestoreFormSchema,
} from '@/core/googleDriveFormSchema';
import type { GoogleDriveRemoteLibrarySummary, GoogleDriveTokens } from '@/core/googleDrive';

/** 移动端从 Google Drive 登录、选择资料库 ID 并编辑本地显示名称的表单区域。 */
export function MobileGoogleDriveRestoreSection({
  formId,
  busy,
  phase,
  tokens,
  libraries,
  selectedRootId,
  localName,
  alreadyAddedLabel,
  onSignIn,
  onCreateNew,
  onSelectLibrary,
  onLocalNameChange,
  onSubmit,
}: {
  readonly formId: string;
  readonly busy: boolean;
  readonly phase: 'idle' | 'authorizing' | 'loading' | 'restoring';
  readonly tokens?: GoogleDriveTokens;
  readonly libraries?: readonly GoogleDriveRemoteLibrarySummary[];
  readonly selectedRootId: string;
  readonly localName: string;
  readonly alreadyAddedLabel: string;
  readonly onSignIn: () => void;
  readonly onCreateNew: () => void;
  readonly onSelectLibrary: (item: GoogleDriveRemoteLibrarySummary) => void;
  readonly onLocalNameChange: (name: string) => void;
  readonly onSubmit: (submission: { readonly rootId: string; readonly name: string }) => void;
}) {
  const [errors, setErrors] = useState<Partial<Record<'name' | 'rootId', string[]>>>({});

  if (!tokens || !libraries) {
    const signInLabel =
      phase === 'loading'
        ? 'googleDrive.loadingLibraries'
        : phase === 'authorizing' || busy
          ? 'googleDrive.authorizing'
          : 'googleDrive.signInButton';
    return (
      <section className="m-section m-form-section">
        <div className="m-form">
          <p className="m-page-desc">{localize('googleDrive.restoreDescription')}</p>
          <button
            type="button"
            className="m-float-action is-solid is-full"
            disabled={busy}
            data-testid="mobile-google-drive-restore-login"
            onClick={onSignIn}
          >
            <LogIn aria-hidden size={17} strokeWidth={1.9} />
            <span>{localize(signInLabel)}</span>
          </button>
        </div>
      </section>
    );
  }

  const hasAvailable = libraries.some((item) => !item.alreadyRegistered);

  return (
    <form
      id={formId}
      className="m-section m-form-section"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const parsed = googleDriveRestoreFormSchema.safeParse({
          rootId: selectedRootId,
          name: localName,
        });
        if (!parsed.success) {
          setErrors(z.flattenError(parsed.error).fieldErrors);
          return;
        }
        setErrors({});
        onSubmit(parsed.data);
      }}
    >
      <div className="m-form">
        <div className="m-gdrive-account-row">
          <span className="m-field-hint m-gdrive-account-email">
            {tokens.email
              ? localize('googleDrive.authorizedAccount', { email: tokens.email })
              : localize('googleDrive.settingsAccountUnknown')}
          </span>
          <button
            type="button"
            className="m-link-button m-gdrive-account-switch"
            disabled={busy}
            onClick={onSignIn}
          >
            {localize('googleDrive.switchAccount')}
          </button>
        </div>

        {libraries.length === 0 ? (
          <div className="m-notice-box m-gdrive-empty">
            <p>{localize('googleDrive.emptyLibraries')}</p>
            <button
              type="button"
              className="m-button is-primary"
              disabled={busy}
              data-testid="mobile-google-drive-go-create"
              onClick={onCreateNew}
            >
              {localize('googleDrive.goToCreate')}
            </button>
          </div>
        ) : (
          <>
            <div className="m-field">
              <span className="m-field-label">{localize('googleDrive.selectLibraryLabel')}</span>
              <ul
                className="m-nav-list m-gdrive-restore-list"
                data-testid="mobile-google-drive-restore-list"
              >
                {libraries.map((item) => {
                  const selected = item.rootId === selectedRootId;
                  return (
                    <li key={item.rootId}>
                      <button
                        type="button"
                        className="m-nav-row"
                        aria-pressed={selected}
                        disabled={busy || item.alreadyRegistered}
                        data-testid="mobile-google-drive-restore-item"
                        onClick={() => {
                          if (errors.rootId) setErrors((prev) => ({ ...prev, rootId: undefined }));
                          onSelectLibrary(item);
                        }}
                      >
                        <span className="m-nav-row-icon" aria-hidden>
                          <Cloud size={18} strokeWidth={1.65} />
                        </span>
                        <div className="m-nav-row-body">
                          <div className="m-nav-row-title">{item.name}</div>
                          <div className="m-nav-row-subtitle is-wrap">
                            {formatGoogleDriveRestoreSubtitle(
                              item,
                              getCurrentLocale(),
                              alreadyAddedLabel,
                            )}
                          </div>
                        </div>
                        {selected ? (
                          <span className="m-nav-row-trailing" aria-hidden>
                            <Check size={16} strokeWidth={2} />
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {errors.rootId?.[0] ? (
                <p className="m-field-error" role="alert">
                  {errors.rootId[0]}
                </p>
              ) : null}
            </div>

            {hasAvailable ? (
              <label className="m-field">
                <span className="m-field-label">{localize('googleDrive.localNameLabel')}</span>
                <div className={errors.name?.[0] ? 'm-input-box is-invalid' : 'm-input-box'}>
                  <input
                    type="text"
                    className="m-input"
                    enterKeyHint="done"
                    disabled={busy}
                    placeholder={localize('onboarding.namePlaceholder')}
                    value={localName}
                    data-testid="mobile-google-drive-restore-name"
                    onChange={(event) => {
                      onLocalNameChange(event.target.value);
                      if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                    }}
                  />
                </div>
                {errors.name?.[0] ? (
                  <p className="m-field-error" role="alert">
                    {errors.name[0]}
                  </p>
                ) : null}
              </label>
            ) : null}
          </>
        )}
      </div>
    </form>
  );
}
