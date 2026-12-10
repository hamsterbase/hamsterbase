import { Link2, LoaderCircle } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import './linkImportFields.css';

interface LinkFields {
  input: string;
  title: string;
  url: string;
  confirmation: boolean;
  canPaste?: boolean;
  busy: boolean;
  status: 'idle' | 'loading' | 'recognized';
  error: string;
  existing?: { fileType: string };
  setInput(text: string): void;
  paste(): Promise<void>;
  setTitle(text: string): void;
}

/** 链接与标题输入：识别到的标题直接填入输入框，只在识别进行中显示中性的加载提示。 */
export function LinkImportFields({ draft }: { draft: LinkFields }) {
  const loading = draft.status === 'loading';
  return (
    <div className="hb-link-fields">
      {!draft.confirmation && (
        <div className="hb-link-field">
          <label htmlFor="hb-import-url">{localize('import.url')}</label>
          <div className={draft.canPaste !== false ? 'hb-link-input' : 'hb-link-input is-no-paste'}>
            <input
              id="hb-import-url"
              data-testid="import-url"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={draft.busy}
              value={draft.input}
              placeholder="https://"
              onChange={(e) => draft.setInput(e.currentTarget.value)}
            />
            {draft.canPaste !== false && (
              <button
                type="button"
                className="hb-link-paste"
                disabled={draft.busy}
                onClick={() => void draft.paste()}
              >
                {localize('import.paste')}
              </button>
            )}
          </div>
        </div>
      )}
      <div className="hb-link-field">
        <div className="hb-link-title-label">
          <label htmlFor="hb-import-title">
            {localize(draft.confirmation ? 'import.editableTitle' : 'import.optionalTitle')}
          </label>
          {loading && (
            <span role="status" className="hb-link-status">
              <LoaderCircle aria-hidden size={12} strokeWidth={2} />
              {localize('import.recognizing')}
            </span>
          )}
        </div>
        <textarea
          className={loading && !draft.title ? 'awaiting-title' : undefined}
          id="hb-import-title"
          data-testid="import-title"
          rows={2}
          disabled={draft.busy}
          value={draft.title}
          onChange={(e) => draft.setTitle(e.currentTarget.value)}
        />
      </div>
      {draft.confirmation && (
        <div className="hb-link-source">
          <Link2 aria-hidden size={13} strokeWidth={1.75} />
          <span>{draft.url}</span>
        </div>
      )}
      {draft.existing && (
        <p role="status" className="hb-link-note">
          {localize(
            draft.existing.fileType === 'url'
              ? 'import.duplicateBookmark'
              : 'import.alreadySnapshot',
          )}
        </p>
      )}
      {draft.error && (
        <p role="alert" className="hb-link-note is-error">
          {draft.error}
        </p>
      )}
    </div>
  );
}
