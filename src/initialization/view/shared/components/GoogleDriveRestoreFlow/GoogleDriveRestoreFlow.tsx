import { Button, Input, SettingsGroup } from '@hamsterbase/ui';
import { Check, Cloud, LogIn } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import {
  formatGoogleDriveRestoreSubtitle,
  googleDriveRestoreFormSchema,
} from '@/core/googleDriveFormSchema';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { fieldStyles } from '@/initialization/view/shared/styles/fieldStyles';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import type { GoogleDriveRemoteLibrarySummary, GoogleDriveTokens } from '@/core/googleDrive';

/** Web 与桌面端共用的从 Google Drive 选择资料库 ID 并恢复的交互内容。 */
export function GoogleDriveRestoreFlow({
  formId,
  busy,
  tokens,
  libraries,
  selectedRootId,
  localName,
  onSignIn,
  onSelectRootId,
  onLocalNameChange,
  onCreateNewInstead,
  onSubmit,
}: {
  readonly formId: string;
  readonly busy: boolean;
  readonly tokens?: GoogleDriveTokens;
  readonly libraries?: readonly GoogleDriveRemoteLibrarySummary[];
  readonly selectedRootId: string;
  readonly localName: string;
  readonly onSignIn: () => void;
  readonly onSelectRootId: (library: GoogleDriveRemoteLibrarySummary) => void;
  readonly onLocalNameChange: (name: string) => void;
  readonly onCreateNewInstead?: () => void;
  readonly onSubmit: (submission: { readonly rootId: string; readonly name: string }) => void;
}) {
  const [errors, setErrors] = useState<Partial<Record<'name' | 'rootId', string[]>>>({});

  if (!tokens || !libraries) {
    return (
      <div className="mt-6 flex flex-col items-start gap-3">
        <Button
          data-testid={desktopInitializationTestIds.googleDriveRestoreLogin}
          loading={busy}
          icon={<LogIn aria-hidden size={15} strokeWidth={1.8} />}
          size="lg"
          type="button"
          onClick={onSignIn}
        >
          {localize(busy ? 'googleDrive.authorizing' : 'googleDrive.signInButton')}
        </Button>
      </div>
    );
  }

  return (
    <form
      id={formId}
      className={onboardingStyles.Form}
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
      <div className="flex items-center justify-between gap-3 text-xs text-muted">
        <span>
          {tokens.email
            ? localize('googleDrive.authorizedAccount', { email: tokens.email })
            : localize('googleDrive.settingsAccountUnknown')}
        </span>
        <Button disabled={busy} size="sm" type="button" variant="link" onClick={onSignIn}>
          {localize('googleDrive.switchAccount')}
        </Button>
      </div>

      {libraries.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-control border border-line bg-surface p-4 text-sm text-body">
          <p className="m-0">{localize('googleDrive.emptyLibraries')}</p>
          {onCreateNewInstead ? (
            <Button
              disabled={busy}
              size="sm"
              type="button"
              variant="secondary"
              onClick={onCreateNewInstead}
            >
              {localize('googleDrive.goToCreate')}
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <span className={onboardingStyles.PhraseLabel}>
              {localize('googleDrive.selectLibraryLabel')}
            </span>
            <div
              className="flex flex-col gap-2"
              data-testid={desktopInitializationTestIds.googleDriveRestoreList}
              role="radiogroup"
              aria-label={localize('googleDrive.selectLibraryLabel')}
            >
              {libraries.map((item) => {
                const selected = item.rootId === selectedRootId;
                return (
                  <SettingsGroup
                    key={item.rootId}
                    data-testid={desktopInitializationTestIds.googleDriveRestoreItem}
                    layout="separated"
                    items={[
                      {
                        id: item.rootId,
                        type: 'label',
                        title: item.name,
                        description: formatGoogleDriveRestoreSubtitle(
                          item,
                          getCurrentLocale(),
                          localize('googleDrive.alreadyAddedBadge'),
                        ),
                        icon: <Cloud size={16} strokeWidth={1.7} />,
                        value: selected ? <Check size={15} strokeWidth={2} /> : null,
                        disabled: busy || item.alreadyRegistered,
                        variant: selected ? 'strong' : undefined,
                        onClick: () => {
                          if (errors.rootId) {
                            setErrors((previous) => ({ ...previous, rootId: undefined }));
                          }
                          onSelectRootId(item);
                        },
                      },
                    ]}
                  />
                );
              })}
            </div>
            {errors.rootId?.[0] ? (
              <p className={onboardingStyles.PhraseError} role="alert">
                {errors.rootId[0]}
              </p>
            ) : null}
          </div>

          <label className="flex flex-col gap-1.5">
            <span className={onboardingStyles.PhraseLabel}>
              {localize('googleDrive.localNameLabel')}
            </span>
            <Input
              aria-invalid={errors.name?.[0] ? true : undefined}
              className={fieldStyles.Input}
              data-testid={desktopInitializationTestIds.googleDriveRestoreName}
              disabled={busy}
              placeholder={localize('onboarding.namePlaceholder')}
              value={localName}
              onChange={(event) => {
                onLocalNameChange(event.target.value);
                if (errors.name) setErrors((previous) => ({ ...previous, name: undefined }));
              }}
            />
            {errors.name?.[0] ? (
              <p className={onboardingStyles.PhraseError} role="alert">
                {errors.name[0]}
              </p>
            ) : null}
          </label>
        </>
      )}
    </form>
  );
}
