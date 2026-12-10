import { SettingsGroup } from '@hamsterbase/ui/mobile';
import { Check, FileText, Link2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@/base/utils/error';
import { evaluateSmartView } from '@/core/filter/evaluateSmartView';
import { ruleStarters, smartViewAiPrompt, webpageDomain } from '@/core/filter/webpageRules';
import { SMART_VIEW_SCHEMA_VERSION, type SmartView } from '@/core/smartViewModels';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileConfirmSheet } from '@/mobile/view/shared/components/MobileConfirmSheet/MobileConfirmSheet';
import { MobileViewReferenceSheet } from '../MobileViewReferenceSheet/MobileViewReferenceSheet';

export interface MobileViewEditorFormProps {
  readonly formId: string;
  readonly original?: SmartView;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onSaved: (viewId: string, created: boolean) => void;
  readonly onDeleted: () => void;
}

/** 移动端新建/编辑智能视图表单：实时评估筛选脚本，支持快速模板、AI 提示词与语法参考。 */
export function MobileViewEditorForm({
  formId,
  original,
  onBusyChange,
  onSaved,
  onDeleted,
}: MobileViewEditorFormProps) {
  const ruleInputId = useId();
  const smartViewService = useService(ISmartViewService);
  const webpageService = useService(IWebpageService);
  const browsingService = useService(IMobileBrowsingService);
  const clipboardService = useService(IClipboardService);
  const toastService = useService(IMobileToastService);

  useWatchEvent(webpageService.onDidChange);

  const [initialFields] = useState(() =>
    original
      ? { name: original.name, description: original.description, rule: original.rule }
      : undefined,
  );
  const [name, setName] = useState(original?.name ?? '');
  const [description, setDescription] = useState(original?.description ?? '');
  const [rule, setRule] = useState(original?.rule ?? '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string>();

  const busy = saving || deleting;
  const items = webpageService.getState().items;
  const matches = evaluateSmartView(
    {
      schemaVersion: SMART_VIEW_SCHEMA_VERSION,
      rule,
      sortBy: original?.sortBy,
      sortOrder: original?.sortOrder,
    },
    items,
  );
  const ok = matches.status === 'ok';
  const invalid = matches.status === 'invalid-rule';
  const hasMatches = ok && matches.items.length > 0;
  const trimmedRule = rule.trim();
  const statusText = ok
    ? localize('view.matchCount', { count: matches.items.length, total: items.length })
    : localize(invalid ? 'view.invalid' : 'view.emptyBadge');

  const applyStarter = (starter: (typeof ruleStarters)[number]) => {
    if (busy) return;
    setRule(starter.rule);
    if (!name.trim()) setName(localize(starter.name));
    if (submitError) setSubmitError(undefined);
  };

  const copyPrompt = async () => {
    try {
      await clipboardService.writeText(smartViewAiPrompt());
      toastService.show({ message: localize('view.copiedPrompt'), variant: 'success' });
    } catch (cause) {
      toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !ok) return;
    setSaving(true);
    onBusyChange(true);
    setSubmitError(undefined);
    try {
      if (original && initialFields) {
        const patch: { name?: string; description?: string; rule?: string } = {};
        if (initialFields.name !== name) patch.name = name;
        if (initialFields.description !== description) patch.description = description;
        if (initialFields.rule !== rule) patch.rule = rule;
        if (Object.keys(patch).length > 0) {
          await smartViewService.updateView(original.id, patch);
        }
        onSaved(original.id, false);
      } else {
        const createdId = await smartViewService.createView({ name, description, rule });
        onSaved(createdId, true);
      }
    } catch (cause) {
      setSubmitError(errorMessage(cause));
      setSaving(false);
      onBusyChange(false);
    }
  };

  const handleDelete = async () => {
    if (!original || busy) return;
    setDeleting(true);
    onBusyChange(true);
    const deleted = await browsingService.deleteView(original.id);
    if (deleted) {
      onDeleted();
    } else {
      setDeleting(false);
      onBusyChange(false);
    }
  };

  const displayTitle = (original?.name ?? name).trim() || localize('view.untitled');

  return (
    <>
      <form id={formId} noValidate onSubmit={(event) => void handleSubmit(event)}>
        <section className="m-section m-form-section">
          <div className="m-form">
            <label className="m-field">
              <span className="m-field-label">{localize('view.name')}</span>
              <div className="m-input-box">
                <input
                  type="text"
                  className="m-input"
                  enterKeyHint="next"
                  disabled={busy}
                  placeholder={localize('view.untitled')}
                  value={name}
                  data-testid="mobile-view-name-input"
                  onChange={(event) => {
                    setName(event.target.value);
                    if (submitError) setSubmitError(undefined);
                  }}
                />
              </div>
            </label>

            <label className="m-field">
              <span className="m-field-label">{localize('view.description')}</span>
              <div className="m-input-box">
                <input
                  type="text"
                  className="m-input"
                  enterKeyHint="next"
                  disabled={busy}
                  value={description}
                  data-testid="mobile-view-description-input"
                  onChange={(event) => {
                    setDescription(event.target.value);
                    if (submitError) setSubmitError(undefined);
                  }}
                />
              </div>
            </label>

            <div className="m-field">
              <div className="m-view-rule-header">
                <label htmlFor={ruleInputId} className="m-field-label">
                  {localize('view.rule')}
                </label>
                <span
                  role="status"
                  className={
                    invalid
                      ? 'm-view-rule-status is-error'
                      : hasMatches
                        ? 'm-view-rule-status is-matched'
                        : 'm-view-rule-status'
                  }
                  data-testid="mobile-view-rule-status"
                >
                  {statusText}
                </span>
              </div>
              <div
                className={
                  invalid ? 'm-input-box is-textarea is-invalid' : 'm-input-box is-textarea'
                }
              >
                <textarea
                  id={ruleInputId}
                  className="m-textarea m-mono"
                  rows={3}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={busy}
                  placeholder={localize('view.rulePlaceholder')}
                  aria-invalid={invalid || undefined}
                  value={rule}
                  data-testid="mobile-view-rule-input"
                  onChange={(event) => {
                    setRule(event.target.value);
                    if (submitError) setSubmitError(undefined);
                  }}
                />
              </div>
              {invalid && matches.ruleError ? (
                <pre
                  role="alert"
                  className="m-view-rule-error m-mono"
                  data-testid="mobile-view-rule-error"
                >
                  {matches.ruleError}
                </pre>
              ) : null}
              {hasMatches ? (
                <div className="m-view-preview" data-testid="mobile-view-preview">
                  <ul aria-label={localize('view.preview')} className="m-view-preview-list">
                    {matches.items.slice(0, 3).map((page) => (
                      <li key={page.id} className="m-view-preview-item">
                        {page.fileType === 'url' ? (
                          <Link2
                            aria-hidden
                            size={13}
                            strokeWidth={1.65}
                            className="m-view-preview-icon"
                          />
                        ) : (
                          <FileText
                            aria-hidden
                            size={13}
                            strokeWidth={1.65}
                            className="m-view-preview-icon"
                          />
                        )}
                        <span className="m-view-preview-title">{page.title}</span>
                        <span className="m-view-preview-domain">
                          {webpageDomain(page.url) || localize('library.localSnapshot')}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {matches.items.length > 3 ? (
                    <p className="m-view-preview-more">
                      {localize('view.previewMore', { count: matches.items.length - 3 })}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </section>

        <section className="m-section">
          <h2 className="m-section-title">{localize('view.starters')}</h2>
          <div className="m-view-starter-group" data-testid="mobile-view-starters">
            {ruleStarters.map((starter) => {
              const active = trimmedRule === starter.rule;
              return (
                <button
                  key={starter.name}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  className={active ? 'm-view-starter is-active' : 'm-view-starter'}
                  data-testid={`mobile-view-starter-${starter.name}`}
                  onClick={() => applyStarter(starter)}
                >
                  <div className="m-view-starter-body">
                    <span className="m-view-starter-title">{localize(starter.name)}</span>
                    <code className="m-view-starter-code m-mono">
                      {starter.rule.replaceAll('item.', '')}
                    </code>
                  </div>
                  {active ? (
                    <Check
                      aria-hidden
                      size={16}
                      strokeWidth={1.9}
                      className="m-view-starter-check"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>

        <section className="m-section">
          <SettingsGroup
            title={localize('view.ai')}
            items={[
              {
                id: 'copy-prompt',
                type: 'button',
                title: localize('view.copyPrompt'),
                description: localize('view.aiHelp'),
                disabled: busy,
                'data-testid': 'mobile-view-copy-prompt',
                onClick: () => void copyPrompt(),
              },
              {
                id: 'syntax-reference',
                type: 'button',
                title: localize('view.reference'),
                disabled: busy,
                'data-testid': 'mobile-view-open-reference',
                onClick: () => setReferenceOpen(true),
              },
            ]}
          />
        </section>

        {original ? (
          <section className="m-section">
            <SettingsGroup
              items={[
                {
                  id: 'delete-view',
                  type: 'button',
                  title: localize('view.delete'),
                  danger: true,
                  disabled: busy,
                  'data-testid': 'mobile-view-delete',
                  onClick: () => setConfirmDelete(true),
                },
              ]}
            />
          </section>
        ) : null}

        {submitError ? (
          <div className="m-section">
            <div className="m-error-box" role="alert">
              {submitError}
            </div>
          </div>
        ) : null}
      </form>

      <MobileViewReferenceSheet open={referenceOpen} onClose={() => setReferenceOpen(false)} />

      {original ? (
        <MobileConfirmSheet
          open={confirmDelete}
          title={localize('view.deleteTitle')}
          description={localize('view.deleteDescription', { name: displayTitle })}
          confirmLabel={localize('view.delete')}
          danger
          busy={deleting}
          onConfirm={() => void handleDelete()}
          onClose={() => {
            if (!deleting) setConfirmDelete(false);
          }}
        />
      ) : null}

      <div className="m-bottom-bar">
        <button
          type="submit"
          form={formId}
          disabled={busy || !ok}
          className="m-float-action is-solid is-full"
          data-testid="mobile-view-save"
        >
          {localize('view.save')}
        </button>
      </div>
    </>
  );
}
