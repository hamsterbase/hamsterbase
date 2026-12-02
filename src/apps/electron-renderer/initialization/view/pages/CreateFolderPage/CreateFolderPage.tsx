import { Button, StepIndicator, Textarea } from '@hamsterbase/ui';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { RecoveryPhraseCard } from '@/base/react/RecoveryPhraseCard/RecoveryPhraseCard';
import { useService } from '@/base/react/useService';
import { parseRecoveryPhrase } from '@/core/recoveryPhrase';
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
import { useFolderOperation } from '../../shared/hooks/useFolderOperation';
import { LocationFields } from './components/LocationFields/LocationFields';
import { SyncModeChoice } from './components/SyncModeChoice/SyncModeChoice';

export interface FolderDraft {
  name: string;
  folder: string;
}

type CreateStep = 'location' | 'storage' | 's3' | 'recovery';

const stepLabels = {
  location: 'folder.stepLocation',
  storage: 'folder.stepMode',
  s3: 'folder.stepConnection',
  recovery: 'folder.stepRecovery',
} as const;

/** 新建或从 S3 恢复资料库：位置 → 同步方式（仅新建）→ S3 连接 → 恢复短语，与 Web 设置流程同一套卡片和步骤条。 */
export function CreateFolderPage({
  restore,
  draft: { name, folder },
  changeDraft,
  onBack,
  initialError,
}: {
  restore: boolean;
  draft: FolderDraft;
  changeDraft: (draft: FolderDraft) => void;
  onBack: () => void;
  initialError?: string;
}) {
  const clipboard = useService(IClipboardService);
  const creation = useService(IFolderCreationService);
  const formId = useId();
  const [step, setStep] = useState<CreateStep>('location');
  const [phrase, setPhrase] = useState('');
  const [phraseError, setPhraseError] = useState<string>();
  const [pendingS3, setPendingS3] = useState<{
    connection: S3ConnectionConfig;
    phrase: string;
  }>();
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);
  const operation = useFolderOperation(initialError);
  const { busy, run, error, setError } = operation;
  const steps: readonly CreateStep[] = restore
    ? ['location', 's3']
    : ['location', 'storage', 's3', 'recovery'];
  const back = () => {
    setError(undefined);
    setPhraseError(undefined);
    if (step === 'location') onBack();
    else if (step === 'recovery') {
      setAcknowledged(false);
      setCopied(false);
      setPendingS3(undefined);
      setStep('s3');
    } else setStep(step === 's3' && !restore ? 'storage' : 'location');
  };
  const createLocal = () => void run(() => creation.create({ name }));
  const completeS3Creation = () => {
    if (!pendingS3) return;
    void run(() =>
      creation.create({
        name,
        connection: pendingS3.connection,
        backedUpRecoveryPhrase: pendingS3.phrase,
      }),
    );
  };
  // 每一步的主按钮用不同 key，避免点击「继续」后同一个按钮立即变成下一步的提交按钮。
  const primary =
    step === 'location' ? (
      <Button disabled={busy || !folder} form={formId} key="location" size="lg" type="submit">
        {localize('common.continue')}
      </Button>
    ) : step === 'storage' ? null : step === 'recovery' ? (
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
        icon={
          restore ? (
            <ShieldCheck aria-hidden size={15} strokeWidth={1.8} />
          ) : (
            <KeyRound aria-hidden size={15} strokeWidth={1.8} />
          )
        }
        form={formId}
        key="s3"
        size="lg"
        type="submit"
      >
        {restore
          ? localize(busy ? 'restore.restoring' : 'restore.submit')
          : localize(busy ? 'onboarding.checking' : 'onboarding.testAndContinue')}
      </Button>
    );
  return (
    <SetupPageLayout>
      <SetupContainer
        header={
          <div className={onboardingStyles.PageHeader}>
            <StepIndicator
              activeId={step}
              aria-label={localize(restore ? 'folder.restore' : 'folder.new')}
              steps={steps.map((id, index) => ({
                id,
                label: `${String(index + 1).padStart(2, '0')} ${localize(stepLabels[id])}`,
              }))}
            />
          </div>
        }
        footer={
          <div className={onboardingStyles.Footer}>
            <Button variant="link" disabled={busy} onClick={back}>
              {localize('common.back')}
            </Button>
            {primary ? (
              <div className={onboardingStyles.FooterActions}>
                {step === 's3' && !restore && error ? (
                  <Button disabled={busy} size="lg" variant="secondary" onClick={createLocal}>
                    {localize('folder.createLocal')}
                  </Button>
                ) : null}
                {primary}
              </div>
            ) : null}
          </div>
        }
      >
        <div
          className={onboardingStyles.Content}
          data-testid={
            step === 'recovery' ? desktopInitializationTestIds.onboardingRecovery : undefined
          }
        >
          {step === 'location' ? (
            <>
              <TitleDescription
                title={localize(restore ? 'folder.restore' : 'folder.new')}
                description={localize(restore ? 'folder.restoreHint' : 'folder.newHint')}
              />
              <LocationFields
                busy={busy}
                formId={formId}
                name={name}
                note={folder ? creation.locationNote(folder) : undefined}
                folder={folder}
                onNameChange={(next) => changeDraft({ name: next, folder })}
                onChooseFolder={() =>
                  void run(async () => {
                    const value = await creation.chooseFolder();
                    if (value) changeDraft({ name, folder: value });
                  })
                }
                onSubmit={() =>
                  void run(async () => {
                    await creation.validateFolder(name);
                    setStep(restore ? 's3' : 'storage');
                  })
                }
              />
            </>
          ) : null}
          {step === 'storage' ? (
            <SyncModeChoice
              busy={busy}
              onCreateLocal={createLocal}
              onConfigureS3={() => {
                setError(undefined);
                setStep('s3');
              }}
            />
          ) : null}
          {step === 's3' ? (
            <>
              <TitleDescription
                title={localize(restore ? 'folder.restoreConnectTitle' : 'folder.connectTitle')}
                description={localize('folder.s3Access')}
              />
              {/* 恢复必须的短语放在连接信息前，窗口较矮时也不用滚动才能看到。 */}
              {restore ? (
                <label className={onboardingStyles.PhraseField}>
                  <span className={onboardingStyles.PhraseLabel}>
                    {localize('restore.phraseLabel')}
                  </span>
                  <Textarea
                    aria-invalid={phraseError ? true : undefined}
                    autoCapitalize="none"
                    autoCorrect="off"
                    className={onboardingStyles.PhraseArea}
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
              ) : null}
              <S3Fields
                busy={busy}
                formId={formId}
                libraryName={name}
                onSubmit={({ storage: { config: connection } }) =>
                  run(async () => {
                    if (restore) {
                      const recoveryPhrase = parseRecoveryPhrase(phrase);
                      if (!recoveryPhrase) {
                        setPhraseError(localize('restore.invalidPhrase'));
                        return;
                      }
                      setPhraseError(undefined);
                      await creation.create({ name, connection, recoveryPhrase });
                      return;
                    }
                    const preparedPhrase = await creation.prepareS3(connection);
                    setAcknowledged(false);
                    setCopied(false);
                    setPendingS3({ connection, phrase: preparedPhrase });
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
