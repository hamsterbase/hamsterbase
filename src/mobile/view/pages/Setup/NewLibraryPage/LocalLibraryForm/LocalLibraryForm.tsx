import { useState } from 'react';
import { localize } from '@/base/locales/nls';

export function LocalLibraryForm({
  formId,
  busy,
  onSubmit,
}: {
  formId: string;
  busy: boolean;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  return (
    <section className="m-section m-form-section">
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void onSubmit(name.trim());
        }}
      >
        <label className="m-field">
          <span className="m-field-label">{localize('onboarding.libraryName')}</span>
          <div className="m-input-box">
            <input
              className="m-input"
              required
              pattern=".*\S.*"
              disabled={busy}
              placeholder={localize('onboarding.namePlaceholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
        </label>
      </form>
    </section>
  );
}
