import { Button, Checkbox } from '@hamsterbase-modules/ui';
import { Check, Copy, Download } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

const styles = {
  // 与 SettingsGroup、表单卡片保持同一套白/暗面板外描边、圆角和 24px 上间距。
  RecoveryCard: 'rounded-(--hub-radius-card) bg-surface p-4 shadow-[var(--hb-control-shadow)]',
  RecoveryCardSpacing: 'mt-6',
  RecoveryHeader: 'mb-3.5 flex items-center justify-between gap-3',
  RecoveryLabel: 'font-ui text-ui-body font-medium leading-4 text-ink',
  RecoveryActions: 'flex items-center gap-1.5',
  WordGrid: 'grid grid-cols-4 gap-2',
  Word: 'flex items-baseline gap-2 rounded-[6px] border-[0.5px] border-line bg-surface-alt px-2.5 py-2 font-metadata text-[12px] leading-4',
  WordIndex: 'select-none text-[11px] tabular-nums text-faint',
  WordText: 'text-ink',
  // 与 S3 表单 Path Style 确认卡同款容器与文字层级。
  Acknowledgement:
    'mt-4 mb-1 flex cursor-pointer items-start gap-3 rounded-(--hub-radius-card) bg-surface px-4 py-3 shadow-[var(--hb-control-shadow)] transition-colors duration-100 hover:bg-surface-alt',
  Checkbox: 'mt-0.5',
  AcknowledgementBody: 'min-w-0',
  AcknowledgementText: cx(font.Ui, 'block font-medium text-ink'),
  Hint: cx(font.UiSmall, 'mt-0.5 block text-muted'),
};
export function RecoveryPhraseCard({
  phrase,
  busy,
  copied,
  acknowledged,
  ackLabel,
  hint,
  hintClass,
  cardClass,
  wordsTestId,
  ackTestId,
  onCopy,
  onDownload,
  onAcknowledgedChange,
}: {
  phrase?: string;
  busy: boolean;
  copied: boolean;
  acknowledged: boolean;
  ackLabel: string;
  hint: string;
  hintClass?: string;
  cardClass?: string;
  wordsTestId?: string;
  ackTestId?: string;
  onCopy: () => void;
  onDownload: () => void;
  onAcknowledgedChange: (value: boolean) => void;
}) {
  const words = phrase?.split(' ') ?? [];
  return (
    <>
      <div className={cx(styles.RecoveryCard, cardClass ?? styles.RecoveryCardSpacing)}>
        <div className={styles.RecoveryHeader}>
          <span className={styles.RecoveryLabel}>{localize('restore.phraseLabel')}</span>
          <div className={styles.RecoveryActions}>
            <Button disabled={busy} size="md" variant="secondary" onClick={onCopy}>
              {copied ? (
                <Check size={13} strokeWidth={1.8} />
              ) : (
                <Copy size={13} strokeWidth={1.7} />
              )}
              {copied ? localize('common.copied') : localize('onboarding.copyPhrase')}
            </Button>
            <Button disabled={busy} size="md" variant="secondary" onClick={onDownload}>
              <Download size={13} strokeWidth={1.7} />
              {localize('onboarding.downloadFile')}
            </Button>
          </div>
        </div>
        <div className={styles.WordGrid} data-testid={wordsTestId} translate="no">
          {words.map((word, index) => (
            <span className={styles.Word} key={`${index}-${word}`}>
              <span className={styles.WordIndex}>{String(index + 1).padStart(2, '0')}</span>
              <span className={styles.WordText}>{word}</span>
            </span>
          ))}
        </div>
      </div>
      <label className={styles.Acknowledgement}>
        <Checkbox
          checked={acknowledged}
          className={styles.Checkbox}
          data-testid={ackTestId}
          disabled={busy}
          onChange={(event) => onAcknowledgedChange(event.target.checked)}
        />
        <span className={styles.AcknowledgementBody}>
          <span className={styles.AcknowledgementText}>{ackLabel}</span>
          <span className={hintClass ?? styles.Hint}>{hint}</span>
        </span>
      </label>
    </>
  );
}
