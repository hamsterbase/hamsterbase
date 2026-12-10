import { Button, StepIndicator } from '@hamsterbase/ui';
import { Cloud, KeyRound, ShieldCheck } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { RecoveryPhraseCard } from '@/base/react/RecoveryPhraseCard/RecoveryPhraseCard';
import { useService } from '@/base/react/useService';
import { GoogleOAuthCancelledError, type GoogleDriveTokens } from '@/core/googleDrive';
import { generateGoogleDriveRootId } from '@/core/googleDriveFormSchema';
import type { S3ConnectionConfig } from '@/core/storageConnection';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { S3Fields } from '@/initialization/view/shared/components/S3Fields/S3Fields';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { utilityStyles } from '@/initialization/view/shared/styles/utilityStyles';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { IFolderCreationService } from '../../../services/folder-creation/folderCreationService';
import { FolderField } from '../../shared/components/FolderField/FolderField';
import { folderBaseName, type FolderDraft } from '../../shared/folderDraft';
import { useFolderOperation } from '../../shared/hooks/useFolderOperation';
import { LocationFields } from './components/LocationFields/LocationFields';
import { SyncModeChoice } from './components/SyncModeChoice/SyncModeChoice';

type CreateStep = 'mode' | 'local' | 'google-drive' | 's3' | 'recovery';
type StepDisplayId = CreateStep | 'setup';

const stepLabels: Record<StepDisplayId, () => string> = {
  mode: () => localize('folder.stepMode'),
  setup: () => localize('folder.stepSetup'),
  local: () => localize('folder.local'),
  'google-drive': () => localize('googleDrive.title'),
  s3: () => localize('folder.stepConnection'),
  recovery: () => localize('folder.stepRecovery'),
};

/** 新建本地资料库文件夹：先选择同步方式（仅本地 / Google Drive / S3），再填写对应表单。 */
export function CreateFolderPage({
  draft: { name, folder },
  changeDraft,
  onBack,
  initialError,
}: {
  draft: FolderDraft;
  changeDraft: (draft: FolderDraft) => void;
  onBack: () => void;
  initialError?: string;
}) {
  const clipboard = useService(IClipboardService);
  const creation = useService(IFolderCreationService);
  const formId = useId();
  const [step, setStep] = useState<CreateStep>('mode');
  const [folderError, setFolderError] = useState<string>();
  const [pendingS3, setPendingS3] = useState<{
    name: string;
    connection: S3ConnectionConfig;
    phrase: string;
  }>();
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);
  const [gdriveTokens, setGdriveTokens] = useState<GoogleDriveTokens>();
  const [gdrivePhase, setGdrivePhase] = useState<'idle' | 'authorizing' | 'creating'>('idle');
  const createRootIdRef = useRef<string>(undefined);
  const abortRef = useRef<AbortController>(undefined);
  const attachCleanup = useCallback(
    (node: HTMLDivElement | null) => (node ? () => abortRef.current?.abort() : undefined),
    [],
  );

  const operation = useFolderOperation(initialError);
  const { busy, run, error, setError } = operation;

  const steps: readonly StepDisplayId[] =
    step === 'mode'
      ? ['mode', 'setup']
      : step === 's3' || step === 'recovery'
        ? ['mode', 's3', 'recovery']
        : ['mode', step];

  const chooseFolder = () =>
    void run(async () => {
      const value = await creation.chooseFolder();
      if (!value) return;
      setFolderError(undefined);
      const nextName = name.trim() ? name : folderBaseName(value);
      changeDraft({ name: nextName, folder: value });
    });

  const back = () => {
    abortRef.current?.abort();
    setError(undefined);
    setFolderError(undefined);
    if (step === 'mode') {
      onBack();
    } else if (step === 'recovery') {
      setAcknowledged(false);
      setCopied(false);
      setPendingS3(undefined);
      setStep('s3');
    } else {
      setStep('mode');
    }
  };

  const createLocal = () => {
    if (!folder) {
      setFolderError(localize('folder.error.chooseEmptyFolder'));
      return;
    }
    void run(() => creation.create({ name }));
  };

  const createGoogleDrive = () => {
    if (!folder) {
      setFolderError(localize('folder.error.chooseEmptyFolder'));
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    void run(async () => {
      try {
        await creation.validateFolder(name);
        let tokens = gdriveTokens;
        if (!tokens) {
          setGdrivePhase('authorizing');
          tokens = await creation.authorizeGoogleDrive(controller.signal);
          setGdriveTokens(tokens);
        }
        setGdrivePhase('creating');
        createRootIdRef.current ??= generateGoogleDriveRootId();
        await creation.create({
          name,
          googleDrive: {
            rootId: createRootIdRef.current,
            tokens,
          },
          googleDriveRestore: false,
        });
      } catch (cause) {
        if (cause instanceof GoogleOAuthCancelledError) return;
        throw cause;
      } finally {
        setGdrivePhase('idle');
      }
    });
  };

  const completeS3Creation = () => {
    if (!pendingS3) return;
    void run(() =>
      creation.create({
        name: pendingS3.name,
        connection: pendingS3.connection,
        backedUpRecoveryPhrase: pendingS3.phrase,
      }),
    );
  };

  // 每一步的主按钮用不同 key，避免切换步骤后按钮实例复用引发误触。
  const primary =
    step === 'mode' ? null : step === 'local' ? (
      <Button
        data-testid={desktopInitializationTestIds.createLibrarySubmit}
        loading={busy}
        form={formId}
        key="local"
        size="lg"
        type="submit"
      >
        {localize(busy ? 'onboarding.creating' : 'onboarding.createLibrary')}
      </Button>
    ) : step === 'google-drive' ? (
      <Button
        data-testid={desktopInitializationTestIds.googleDriveConnectSubmit}
        loading={busy}
        icon={<Cloud aria-hidden size={15} strokeWidth={1.8} />}
        form={formId}
        key="google-drive"
        size="lg"
        type="submit"
      >
        {localize(
          gdrivePhase === 'authorizing'
            ? 'googleDrive.authorizing'
            : gdrivePhase === 'creating'
              ? 'googleDrive.creating'
              : 'googleDrive.connectAndCreate',
        )}
      </Button>
    ) : step === 'recovery' ? (
      <Button
        data-testid={desktopInitializationTestIds.createLibrarySubmit}
        disabled={!acknowledged || !pendingS3}
        loading={busy}
        icon={<ShieldCheck aria-hidden size={15} strokeWidth={1.8} />}
        key="recovery"
        size="lg"
        type="button"
        onClick={completeS3Creation}
      >
        {localize(busy ? 'onboarding.creating' : 'onboarding.createLibrary')}
      </Button>
    ) : (
      <Button
        loading={busy}
        icon={<KeyRound aria-hidden size={15} strokeWidth={1.8} />}
        form={formId}
        key="s3"
        size="lg"
        type="submit"
      >
        {localize(busy ? 'onboarding.checking' : 'onboarding.testAndContinue')}
      </Button>
    );

  return (
    <SetupPageLayout>
      <SetupContainer
        header={
          <div className={onboardingStyles.PageHeader}>
            <StepIndicator
              activeId={step}
              aria-label={localize('folder.new')}
              steps={steps.map((id, index) => ({
                id,
                label: `${String(index + 1).padStart(2, '0')} ${stepLabels[id]()}`,
              }))}
            />
          </div>
        }
        footer={
          <div className={onboardingStyles.Footer}>
            <Button variant="link" disabled={busy && gdrivePhase !== 'authorizing'} onClick={back}>
              {localize('common.back')}
            </Button>
            {primary ? <div className={onboardingStyles.FooterActions}>{primary}</div> : null}
          </div>
        }
      >
        <div
          ref={attachCleanup}
          className={onboardingStyles.Content}
          data-testid={
            step === 'recovery' ? desktopInitializationTestIds.onboardingRecovery : undefined
          }
        >
          {step === 'mode' ? (
            <SyncModeChoice
              busy={busy}
              onSelectLocal={() => {
                setError(undefined);
                setFolderError(undefined);
                setStep('local');
              }}
              onSelectGoogleDrive={() => {
                setError(undefined);
                setFolderError(undefined);
                setStep('google-drive');
              }}
              onSelectS3={() => {
                setError(undefined);
                setFolderError(undefined);
                setStep('s3');
              }}
            />
          ) : null}

          {step === 'local' ? (
            <>
              <TitleDescription
                title={localize('folder.new')}
                description={localize('folder.localHint')}
              />
              <LocationFields
                busy={busy}
                folder={folder}
                folderError={folderError}
                formId={formId}
                name={name}
                note={folder ? creation.locationNote(folder) : undefined}
                onChooseFolder={chooseFolder}
                onNameChange={(next) => changeDraft({ name: next, folder })}
                onSubmit={createLocal}
              />
            </>
          ) : null}

          {step === 'google-drive' ? (
            <>
              <TitleDescription
                title={localize('googleDrive.newTitle')}
                description={localize('googleDrive.newDescription')}
              />
              {gdriveTokens ? (
                <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted">
                  <span>
                    {gdriveTokens.email
                      ? localize('googleDrive.authorizedAccount', { email: gdriveTokens.email })
                      : localize('googleDrive.settingsAccountUnknown')}
                  </span>
                  <Button
                    disabled={busy}
                    size="sm"
                    type="button"
                    variant="link"
                    onClick={() => setGdriveTokens(undefined)}
                  >
                    {localize('googleDrive.switchAccount')}
                  </Button>
                </div>
              ) : null}
              <LocationFields
                busy={busy}
                folder={folder}
                folderError={folderError}
                formId={formId}
                name={name}
                note={folder ? creation.locationNote(folder) : undefined}
                onChooseFolder={chooseFolder}
                onNameChange={(next) => changeDraft({ name: next, folder })}
                onSubmit={createGoogleDrive}
              />
            </>
          ) : null}

          {step === 's3' ? (
            <>
              <TitleDescription
                title={localize('folder.connectTitle')}
                description={localize('folder.s3Access')}
              />
              <FolderField
                busy={busy}
                className="mt-6 -mb-2"
                error={folderError}
                folder={folder}
                note={folder ? creation.locationNote(folder) : undefined}
                onChooseFolder={chooseFolder}
              />
              <S3Fields
                busy={busy}
                formId={formId}
                onSubmit={({ name: submittedName, storage: { config: connection } }) =>
                  run(async () => {
                    if (!folder) {
                      setFolderError(localize('folder.error.chooseEmptyFolder'));
                      return;
                    }
                    await creation.validateFolder(submittedName);
                    const preparedPhrase = await creation.prepareS3(connection);
                    setAcknowledged(false);
                    setCopied(false);
                    setPendingS3({ name: submittedName, connection, phrase: preparedPhrase });
                    setStep('recovery');
                  })
                }
              />
            </>
          ) : null}

          {step === 'recovery' && pendingS3 ? (
            <>
              <TitleDescription
                title={localize('onboarding.generateTitle')}
                description={localize('folder.backupDescription')}
              />
              <RecoveryPhraseCard
                acknowledged={acknowledged}
                ackLabel={localize('onboarding.backupAcknowledgement')}
                ackTestId={desktopInitializationTestIds.recoveryAcknowledgement}
                busy={busy}
                copied={copied}
                hint={localize('folder.backupHint')}
                phrase={pendingS3.phrase}
                wordsTestId={desktopInitializationTestIds.recoveryWords}
                onAcknowledgedChange={setAcknowledged}
                onCopy={() =>
                  void run(async () => {
                    await clipboard.writeText(pendingS3.phrase);
                    setCopied(true);
                  })
                }
                onDownload={() => void run(() => creation.exportRecoveryFile(pendingS3.phrase))}
              />
            </>
          ) : null}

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
