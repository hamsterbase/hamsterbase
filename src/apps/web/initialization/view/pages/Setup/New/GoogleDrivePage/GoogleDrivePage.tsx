import { Button } from '@hamsterbase/ui';
import { Cloud } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { SetupStepIndicator } from '@/apps/web/initialization/view/shared/components/SetupStepIndicator/SetupStepIndicator';
import { useLibraryInitialization } from '@/apps/web/initialization/view/shared/hooks/useLibraryInitialization';
import { DESKTOP_SETUP_NEW_PATH } from '@/apps/web/initialization/view/shared/initializationRoutes';
import { GoogleOAuthCancelledError, type GoogleDriveTokens } from '@/core/googleDrive';
import { generateGoogleDriveRootId } from '@/core/googleDriveFormSchema';
import {
  GoogleDriveCreateFields,
  type GoogleDriveCreateSubmission,
} from '@/initialization/view/shared/components/GoogleDriveCreateFields/GoogleDriveCreateFields';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { utilityStyles } from '@/initialization/view/shared/styles/utilityStyles';

/** 使用 Google Drive 新建资料库的页面：填写名称与英文根文件夹 ID 后发起 OAuth 并直接进入资料库。 */
export function GoogleDrivePage() {
  const library = useLibraryInitialization();
  const navigate = useNavigate();
  const formId = useId();
  const [cachedTokens, setCachedTokens] = useState<GoogleDriveTokens>();
  const [phase, setPhase] = useState<'idle' | 'authorizing' | 'creating'>('idle');
  const [localError, setLocalError] = useState<string>();
  const rootIdRef = useRef<string>(undefined);
  const abortRef = useRef<AbortController>(undefined);
  const attachCleanup = useCallback(
    (node: HTMLDivElement | null) => (node ? () => abortRef.current?.abort() : undefined),
    [],
  );

  const busy = phase !== 'idle';
  const error = localError ?? library.error;

  const submitCreate = async (submission: GoogleDriveCreateSubmission) => {
    if (busy) return;
    setLocalError(undefined);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let tokens = cachedTokens;
      if (!tokens) {
        setPhase('authorizing');
        tokens = await library.authorizeGoogleDrive(controller.signal);
        setCachedTokens(tokens);
      }
      setPhase('creating');
      rootIdRef.current ??= generateGoogleDriveRootId();
      await library.createGoogleDrive({
        name: submission.name,
        rootId: rootIdRef.current,
        tokens,
      });
    } catch (cause) {
      if (!(cause instanceof GoogleOAuthCancelledError)) {
        setLocalError(errorMessage(cause));
      }
      setPhase('idle');
    }
  };

  return (
    <SetupPageLayout data-testid={desktopInitializationTestIds.onboarding}>
      <SetupContainer
        footer={
          <div className={onboardingStyles.Footer}>
            <Button
              variant="link"
              disabled={phase === 'creating'}
              onClick={() => {
                abortRef.current?.abort();
                navigate(DESKTOP_SETUP_NEW_PATH);
              }}
            >
              {localize('common.back')}
            </Button>
            <div className={onboardingStyles.FooterActions}>
              <Button
                data-testid={desktopInitializationTestIds.googleDriveConnectSubmit}
                loading={busy}
                icon={<Cloud aria-hidden size={15} strokeWidth={1.8} />}
                form={formId}
                size="lg"
                type="submit"
              >
                {localize(
                  phase === 'authorizing'
                    ? 'googleDrive.authorizing'
                    : phase === 'creating'
                      ? 'googleDrive.creating'
                      : 'googleDrive.connectAndCreate',
                )}
              </Button>
            </div>
          </div>
        }
        header={
          <div className={onboardingStyles.PageHeader}>
            <SetupStepIndicator active="credentials" includeRecovery={false} />
          </div>
        }
      >
        <div
          ref={attachCleanup}
          className={onboardingStyles.Content}
          data-testid={desktopInitializationTestIds.onboardingCredentials}
        >
          <TitleDescription
            title={localize('googleDrive.newTitle')}
            description={localize('googleDrive.newDescription')}
          />
          {cachedTokens ? (
            <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted">
              <span>
                {cachedTokens.email
                  ? localize('googleDrive.authorizedAccount', { email: cachedTokens.email })
                  : localize('googleDrive.settingsAccountUnknown')}
              </span>
              <Button
                disabled={busy}
                size="sm"
                type="button"
                variant="link"
                onClick={() => setCachedTokens(undefined)}
              >
                {localize('googleDrive.switchAccount')}
              </Button>
            </div>
          ) : null}
          <GoogleDriveCreateFields busy={busy} formId={formId} onSubmit={submitCreate} />
          {error ? (
            <div className={utilityStyles.ErrorBox} role="alert">
              {error}
            </div>
          ) : null}
        </div>
      </SetupContainer>
    </SetupPageLayout>
  );
}
