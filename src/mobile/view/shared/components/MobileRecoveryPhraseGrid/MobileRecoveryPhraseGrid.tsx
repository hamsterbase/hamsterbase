import { Check, Copy } from 'lucide-react';
import { localize } from '@/base/locales/nls';

export interface MobileRecoveryPhraseGridProps {
  readonly phrase: string;
  readonly copied: boolean;
  readonly onCopy: () => void;
}

/** 移动端 12 词恢复短语 3×4 展示网格与复制按钮。 */
export function MobileRecoveryPhraseGrid({
  phrase,
  copied,
  onCopy,
}: MobileRecoveryPhraseGridProps) {
  const words = phrase.trim().split(/\s+/).filter(Boolean);

  return (
    <div>
      <div className="m-recovery-grid" data-testid="mobile-recovery-phrase">
        {words.map((word, index) => (
          <div key={`${index}-${word}`} className="m-recovery-word">
            <span className="m-recovery-index">{index + 1}</span>
            <span className="m-recovery-text">{word}</span>
          </div>
        ))}
      </div>
      <div className="m-action-row" style={{ marginInline: 0 }}>
        <button type="button" className="m-button" onClick={onCopy}>
          {copied ? (
            <Check aria-hidden size={16} strokeWidth={2} />
          ) : (
            <Copy aria-hidden size={16} strokeWidth={1.8} />
          )}
          <span>{localize(copied ? 'common.copied' : 'onboarding.copyPhrase')}</span>
        </button>
      </div>
    </div>
  );
}
