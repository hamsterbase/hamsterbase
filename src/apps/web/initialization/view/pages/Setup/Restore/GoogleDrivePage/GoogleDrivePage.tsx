import { Button } from '@hamsterbase-modules/ui';
import { ShieldCheck } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { SetupStepIndicator } from '@/apps/web/initialization/view/shared/components/SetupStepIndicator/SetupStepIndicator';
import { useLibraryInitialization } from '@/apps/web/initialization/view/shared/hooks/useLibraryInitialization';
import {
  DESKTOP_SETUP_NEW_GOOGLE_DRIVE_PATH,
  DESKTOP_SETUP_RESTORE_PATH,
} from '@/apps/web/initialization/view/shared/initializationRoutes';
import {
  GoogleOAuthCancelledError,
  type GoogleDriveRemoteLibrarySummary,
  type GoogleDriveTokens,
} from '@hamsterbase/library';
import { GoogleDriveRestoreFlow } from '@/initialization/view/shared/components/GoogleDriveRestoreFlow/GoogleDriveRestoreFlow';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { setupStyles } from '@/initialization/view/shared/styles/setupStyles';
import { utilityStyles } from '@/initialization/view/shared/styles/utilityStyles';

/** 从 Google Drive 登录、选择资料库 ID 并可编辑本地显示名称后恢复资料库的页面。 */
export function GoogleDrivePage() {
  const library = useLibraryInitialization();
  const navigate = useNavigate();
  const formId = useId();
  const [tokens, setTokens] = useState<GoogleDriveTokens>();
  const [remoteLibraries, setRemoteLibraries] =
    useState<readonly GoogleDriveRemoteLibrarySummary[]>();
  const [selectedRootId, setSelectedRootId] = useState('');
  const [localName, setLocalName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'signing-in' | 'restoring'>('idle');
  const [localError, setLocalError] = useState<string>();
  const abortRef = useRef<AbortController>(undefined);
  const attachCleanup = useCallback(
    (node: HTMLDivElement | null) => (node ? () => abortRef.current?.abort() : undefined),
    [],
  );

  const busy = phase !== 'idle';
  const error = localError ?? library.error;

  const signInAndLoad = async () => {
    if (busy) return;
    setLocalError(undefined);
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('signing-in');

    try {
      const nextTokens = await library.authorizeGoogleDrive(controller.signal);
      const items = await library.listGoogleDriveLibraries(nextTokens);
      const firstAvailable = items.find((item) => !item.alreadyRegistered);
      setTokens(nextTokens);
      setRemoteLibraries(items);
      setSelectedRootId(firstAvailable?.rootId ?? '');
      setLocalName(firstAvailable?.name ?? '');
      setNameEdited(false);
    } catch (cause) {
      if (!(cause instanceof GoogleOAuthCancelledError)) {
        setLocalError(errorMessage(cause));
      }
    } finally {
      setPhase('idle');
    }
  };

  const restoreSelected = async (submission: {
    readonly rootId: string;
    readonly name: string;
  }) => {
    if (busy || !tokens) return;
    setLocalError(undefined);
    setPhase('restoring');
    try {
      await library.restoreGoogleDrive({
        rootId: submission.rootId,
        name: submission.name,
        tokens,
      });
    } catch (cause) {
      setLocalError(errorMessage(cause));
      setPhase('idle');
    }
  };

  const canSubmit = Boolean(tokens && remoteLibraries && remoteLibraries.length > 0);

  return (
    <SetupPageLayout data-testid={desktopInitializationTestIds.onboarding}>
      <SetupContainer
        className={setupStyles.RestoreContainer}
        footer={
          <div className={onboardingStyles.Footer}>
            <Button
              variant="link"
              disabled={phase === 'restoring'}
              onClick={() => {
                abortRef.current?.abort();
                navigate(DESKTOP_SETUP_RESTORE_PATH);
              }}
            >
              {localize('common.back')}
            </Button>
            {canSubmit ? (
              <div className={onboardingStyles.FooterActions}>
                <Button
                  data-testid={desktopInitializationTestIds.googleDriveRestoreSubmit}
                  loading={busy}
                  icon={<ShieldCheck aria-hidden size={15} strokeWidth={1.8} />}
                  form={formId}
                  size="lg"
                  type="submit"
                >
                  {localize(
                    phase === 'restoring' ? 'googleDrive.restoring' : 'googleDrive.restoreSubmit',
                  )}
                </Button>
              </div>
            ) : null}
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
          data-testid={desktopInitializationTestIds.restore}
        >
          <TitleDescription
            title={localize('googleDrive.restoreTitle')}
            description={localize('googleDrive.restoreDescription')}
          />
          <GoogleDriveRestoreFlow
            busy={busy}
            formId={formId}
            libraries={remoteLibraries}
            localName={localName}
            selectedRootId={selectedRootId}
            tokens={tokens}
            onCreateNewInstead={() => navigate(DESKTOP_SETUP_NEW_GOOGLE_DRIVE_PATH)}
            onLocalNameChange={(next) => {
              setLocalName(next);
              setNameEdited(true);
            }}
            onSelectRootId={(item) => {
              setSelectedRootId(item.rootId);
              if (!nameEdited || !localName.trim()) {
                setLocalName(item.name);
              }
            }}
            onSignIn={() => void signInAndLoad()}
            onSubmit={(submission) => void restoreSelected(submission)}
          />
          {error ? (
            <div className={utilityStyles.ErrorBox} role="alert">
              <strong>{localize('restore.errorTitle')}</strong>
              <br />
              {error}
            </div>
          ) : null}
        </div>
      </SetupContainer>
    </SetupPageLayout>
  );
}
