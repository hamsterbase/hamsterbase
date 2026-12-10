import { Button, StepIndicator, Textarea } from '@hamsterbase/ui';
import { ShieldCheck } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import {
  GoogleOAuthCancelledError,
  type GoogleDriveRemoteLibrarySummary,
  type GoogleDriveTokens,
} from '@/core/googleDrive';
import { parseRecoveryPhrase } from '@/core/recoveryPhrase';
import type { LibraryConnection } from '@/core/libraryConnectionQr';
import { IFolderSelectionService } from '@/apps/electron-renderer/services/folder-selection/folderSelectionService';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { GoogleDriveRestoreFlow } from '@/initialization/view/shared/components/GoogleDriveRestoreFlow/GoogleDriveRestoreFlow';
import {
  S3Fields,
  type S3FieldValues,
} from '@/initialization/view/shared/components/S3Fields/S3Fields';
import { S3PairReceiveButton } from '@/initialization/view/shared/components/S3PairReceiveButton/S3PairReceiveButton';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { setupStyles } from '@/initialization/view/shared/styles/setupStyles';
import { utilityStyles } from '@/initialization/view/shared/styles/utilityStyles';
import { IFolderCreationService } from '../../../services/folder-creation/folderCreationService';
import { FolderField } from '../../shared/components/FolderField/FolderField';
import type { FolderDraft } from '../../shared/folderDraft';
import { useFolderOperation } from '../../shared/hooks/useFolderOperation';
import { RestoreSourceChoice } from './components/RestoreSourceChoice/RestoreSourceChoice';

type RestoreStep = 'source' | 'google-drive' | 's3';
type StepDisplayId = RestoreStep | 'setup';

const stepLabels: Record<StepDisplayId, () => string> = {
  source: () => localize('folder.stepSource'),
  setup: () => localize('folder.stepSetup'),
  'google-drive': () => localize('googleDrive.title'),
  s3: () => localize('folder.stepConnection'),
};

/** 恢复已有资料库：先选择渠道（打开本地文件夹 / Google Drive / S3），本地文件夹合法时直接打开。 */
export function RestoreFolderPage({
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
  const selection = useService(IFolderSelectionService);
  const creation = useService(IFolderCreationService);
  const formId = useId();
  const [step, setStep] = useState<RestoreStep>('source');
  const [folderError, setFolderError] = useState<string>();
  const [phrase, setPhrase] = useState('');
  const [phraseError, setPhraseError] = useState<string>();
  const [pairedS3, setPairedS3] = useState<{
    readonly revision: number;
    readonly name: string;
    readonly values: Partial<S3FieldValues>;
  }>();
  const [gdriveTokens, setGdriveTokens] = useState<GoogleDriveTokens>();
  const [gdriveLibraries, setGdriveLibraries] =
    useState<readonly GoogleDriveRemoteLibrarySummary[]>();
  const [selectedRootId, setSelectedRootId] = useState('');
  const [restoreNameEdited, setRestoreNameEdited] = useState(false);
  const abortRef = useRef<AbortController>(undefined);
  const attachCleanup = useCallback(
    (node: HTMLDivElement | null) => (node ? () => abortRef.current?.abort() : undefined),
    [],
  );

  const operation = useFolderOperation(initialError);
  const { busy, run, error, setError } = operation;

  const steps: readonly StepDisplayId[] =
    step === 'source' ? ['source', 'setup'] : ['source', step];

  const chooseFolder = () =>
    void run(async () => {
      const value = await creation.chooseFolder();
      if (!value) return;
      setFolderError(undefined);
      changeDraft({ name, folder: value });
    });

  const back = () => {
    abortRef.current?.abort();
    setError(undefined);
    setFolderError(undefined);
    setPhraseError(undefined);
    if (step === 'source') onBack();
    else setStep('source');
  };

  const signInGoogleDrive = () => {
    const controller = new AbortController();
    abortRef.current = controller;
    void run(async () => {
      try {
        const nextTokens = await creation.authorizeGoogleDrive(controller.signal);
        const items = await creation.listGoogleDriveLibraries(nextTokens);
        const firstAvailable = items.find((item) => !item.alreadyRegistered);
        setGdriveTokens(nextTokens);
        setGdriveLibraries(items);
        setSelectedRootId(firstAvailable?.rootId ?? '');
        if (firstAvailable && !restoreNameEdited) {
          changeDraft({ name: firstAvailable.name, folder });
        }
      } catch (cause) {
        if (cause instanceof GoogleOAuthCancelledError) return;
        throw cause;
      }
    });
  };

  const canSubmitGoogleDriveRestore = Boolean(
    gdriveTokens && gdriveLibraries && gdriveLibraries.length > 0,
  );

  const primary =
    step === 'source' ? null : step === 'google-drive' ? (
      canSubmitGoogleDriveRestore ? (
        <Button
          data-testid={desktopInitializationTestIds.googleDriveRestoreSubmit}
          loading={busy}
          icon={<ShieldCheck aria-hidden size={15} strokeWidth={1.8} />}
          form={formId}
          key="gdrive-restore"
          size="lg"
          type="submit"
        >
          {localize(busy ? 'googleDrive.restoring' : 'googleDrive.restoreSubmit')}
        </Button>
      ) : null
    ) : (
      <Button
        data-testid={desktopInitializationTestIds.restoreSubmit}
        loading={busy}
        icon={<ShieldCheck aria-hidden size={15} strokeWidth={1.8} />}
        form={formId}
        key="s3-restore"
        size="lg"
        type="submit"
      >
        {localize(busy ? 'restore.restoring' : 'restore.submit')}
      </Button>
    );

  return (
    <SetupPageLayout>
      <SetupContainer
        className={step === 'source' ? undefined : setupStyles.RestoreContainer}
        header={
          <div className={onboardingStyles.PageHeader}>
            <StepIndicator
              activeId={step}
              aria-label={localize('libraryManagement.restore')}
              steps={steps.map((id, index) => ({
                id,
                label: `${String(index + 1).padStart(2, '0')} ${stepLabels[id]()}`,
              }))}
            />
          </div>
        }
        footer={
          <div className={onboardingStyles.Footer}>
            <Button variant="link" disabled={busy} onClick={back}>
              {localize('common.back')}
            </Button>
            {primary ? <div className={onboardingStyles.FooterActions}>{primary}</div> : null}
          </div>
        }
      >
        <div
          ref={attachCleanup}
          className={onboardingStyles.Content}
          data-testid={step === 'source' ? undefined : desktopInitializationTestIds.restore}
        >
          {step === 'source' ? (
            <RestoreSourceChoice
              busy={busy}
              onOpenLocal={() => void run(() => selection.pickExisting())}
              onSelectGoogleDrive={() => {
                setError(undefined);
                setFolderError(undefined);
                setStep('google-drive');
              }}
              onSelectS3={() => {
                setError(undefined);
                setFolderError(undefined);
                setPhraseError(undefined);
                setStep('s3');
              }}
            />
          ) : null}

          {step === 'google-drive' ? (
            <>
              <TitleDescription
                title={localize('googleDrive.restoreTitle')}
                description={localize('googleDrive.restoreDescription')}
              />
              <GoogleDriveRestoreFlow
                busy={busy}
                formId={formId}
                libraries={gdriveLibraries}
                localName={name}
                selectedRootId={selectedRootId}
                tokens={gdriveTokens}
                onLocalNameChange={(next) => {
                  setRestoreNameEdited(true);
                  changeDraft({ name: next, folder });
                }}
                onSelectRootId={(item) => {
                  setSelectedRootId(item.rootId);
                  if (!restoreNameEdited || !name.trim()) {
                    changeDraft({ name: item.name, folder });
                  }
                }}
                onSignIn={signInGoogleDrive}
                onSubmit={(submission) => {
                  if (!gdriveTokens) return;
                  if (!folder) {
                    setFolderError(localize('folder.error.chooseEmptyFolder'));
                    return;
                  }
                  void run(() =>
                    creation.create({
                      name: submission.name,
                      googleDrive: {
                        rootId: submission.rootId,
                        tokens: gdriveTokens,
                      },
                      googleDriveRestore: true,
                    }),
                  );
                }}
              />
              {canSubmitGoogleDriveRestore ? (
                <FolderField
                  busy={busy}
                  className="mt-4"
                  error={folderError}
                  folder={folder}
                  note={folder ? creation.locationNote(folder) : undefined}
                  onChooseFolder={chooseFolder}
                />
              ) : null}
            </>
          ) : null}

          {step === 's3' ? (
            <>
              <TitleDescription
                title={localize('folder.restoreConnectTitle')}
                description={localize('restore.description')}
              />
              <S3PairReceiveButton
                busy={busy}
                importedName={pairedS3?.name}
                onRead={({ name: remoteName, config, recoveryPhrase }: LibraryConnection) => {
                  setPairedS3((previous) => ({
                    revision: (previous?.revision ?? 0) + 1,
                    name: remoteName,
                    values: { ...config, name: remoteName, prefix: config.prefix ?? '' },
                  }));
                  setPhrase(recoveryPhrase);
                  setPhraseError(undefined);
                  setError(undefined);
                }}
              />
              <FolderField
                busy={busy}
                className="mt-4"
                error={folderError}
                folder={folder}
                note={folder ? creation.locationNote(folder) : undefined}
                onChooseFolder={chooseFolder}
              />
              {/* 恢复必须的短语放在连接信息前，窗口较矮时也不用滚动才能看到。 */}
              <label className={onboardingStyles.PhraseField}>
                <span className={onboardingStyles.PhraseLabel}>
                  {localize('restore.phraseLabel')}
                </span>
                <Textarea
                  aria-invalid={phraseError ? true : undefined}
                  autoCapitalize="none"
                  autoCorrect="off"
                  className={onboardingStyles.PhraseArea}
                  data-testid={desktopInitializationTestIds.restorePhrase}
                  disabled={busy}
                  form={formId}
                  placeholder={localize('restore.phrasePlaceholder')}
                  rows={2}
                  spellCheck={false}
                  value={phrase}
                  onChange={(event) => {
                    setPhrase(event.target.value);
                    if (phraseError) setPhraseError(undefined);
                  }}
                />
                {phraseError ? (
                  <p className={onboardingStyles.PhraseError} role="alert">
                    {phraseError}
                  </p>
                ) : null}
              </label>
              <S3Fields
                key={pairedS3?.revision}
                initialValues={pairedS3?.values}
                busy={busy}
                formId={formId}
                onSubmit={({ name: submittedName, storage: { config: connection } }) =>
                  run(async () => {
                    if (!folder) {
                      setFolderError(localize('folder.error.chooseEmptyFolder'));
                      return;
                    }
                    const recoveryPhrase = parseRecoveryPhrase(phrase);
                    if (!recoveryPhrase) {
                      setPhraseError(localize('restore.invalidPhrase'));
                      return;
                    }
                    setPhraseError(undefined);
                    await creation.create({
                      name: submittedName,
                      connection,
                      recoveryPhrase,
                      viaPair: Boolean(pairedS3),
                    });
                  })
                }
              />
            </>
          ) : null}

          {error ? (
            <div className={utilityStyles.ErrorBox} role="alert">
              {step === 'source' ? (
                error
              ) : (
                <>
                  <strong>{localize('restore.errorTitle')}</strong>
                  <br />
                  {error}
                </>
              )}
            </div>
          ) : null}
        </div>
      </SetupContainer>
    </SetupPageLayout>
  );
}
