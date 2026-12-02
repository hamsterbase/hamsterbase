import './styles/smartViewEditor.css';
import { useRef } from 'react';
import { Button, Dialog, Input, Textarea } from '@hamsterbase/ui';
import {
  Check,
  ChevronRight,
  Clock,
  Copy,
  FileCode,
  FileText,
  Globe,
  HardDrive,
  Link2,
  Star,
  Tag,
  Trash2,
} from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { cx } from '@/base/styles/cx';
import { ruleFields, ruleReference, ruleStarters, webpageDomain } from '@/core/filter/webpageRules';
import { OPEN_SMART_VIEW_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import { useService } from '@/base/react/useService';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import type { SmartViewDialogController } from './components/SmartViewDialogController';

const starterIcons = {
  'view.starterFavorite': Star,
  'view.starterRecent': Clock,
  'view.starterUntagged': Tag,
  'view.starterDomain': Globe,
  'view.starterMhtml': FileCode,
  'view.starterLarge': HardDrive,
} as const;

export function DesktopSmartViewDialog() {
  const nameInputRef = useRef<HTMLInputElement>(null);
  const ruleInputRef = useRef<HTMLTextAreaElement>(null);
  const overlays = useService(IDesktopOverlayService);
  useWatchEvent(overlays.onOverlayChange);
  const controller = overlays.getOverlay<SmartViewDialogController>(OPEN_SMART_VIEW_COMMAND_ID);
  useWatchEvent(controller?.onStatusChange);
  if (!controller) return null;
  const { draft, matches, busy, original, copied } = controller;
  const invalid = matches.status === 'invalid-rule';
  const ok = matches.status === 'ok';
  const hasMatches = ok && matches.items.length > 0;
  const badge = ok
    ? localize('view.matchCount', { count: matches.items.length, total: controller.total })
    : localize(invalid ? 'view.invalid' : 'view.emptyBadge');
  const trimmedRule = draft.rule.trim();
  const [, ...otherReference] = ruleReference();

  return (
    <Dialog
      width={680}
      dividers
      initialFocusRef={original ? ruleInputRef : nameInputRef}
      title={localize(original ? 'view.editDialogTitle' : 'view.createTitle')}
      closeLabel={localize('common.close')}
      busy={busy}
      zIndex={controller.zIndex}
      onClose={() => controller.dispose()}
      footer={
        <>
          {original ? (
            <Button
              disabled={busy}
              className="hb-quiet-danger -ml-2"
              variant="ghost"
              onClick={() => controller.delete()}
            >
              <Trash2 size={14} strokeWidth={1.5} />
              {localize('view.delete')}
            </Button>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => controller.dispose()}>
              {localize('common.cancel')}
            </Button>
            <Button disabled={busy || !ok} onClick={() => void controller.save()}>
              {localize('view.save')}
            </Button>
          </div>
        </>
      }
    >
      <fieldset disabled={busy} className="hb-view-editor">
        <div className="hb-view-meta-grid">
          <label className="hb-view-field">
            <span className="hb-view-label">{localize('view.name')}</span>
            <Input
              ref={nameInputRef}
              value={draft.name}
              placeholder={localize('view.untitled')}
              onChange={(e) => controller.edit({ name: e.target.value })}
            />
          </label>
          <label className="hb-view-field">
            <span className="hb-view-label">{localize('view.description')}</span>
            <Input
              value={draft.description}
              onChange={(e) => controller.edit({ description: e.target.value })}
            />
          </label>
        </div>

        <section className="hb-view-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="view-rule" className="hb-view-label">
              {localize('view.rule')}
            </label>
            <span
              role="status"
              data-status={invalid ? 'error' : hasMatches ? 'matched' : 'idle'}
              className="hb-rule-badge"
            >
              <span aria-hidden className="hb-rule-badge-dot" />
              {badge}
            </span>
          </div>
          <Textarea
            ref={ruleInputRef}
            id="view-rule"
            value={draft.rule}
            rows={3}
            spellCheck={false}
            placeholder={localize('view.rulePlaceholder')}
            aria-invalid={invalid || undefined}
            className="hb-rule-input"
            onChange={(e) => controller.edit({ rule: e.target.value })}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void controller.save();
              }
            }}
          />
          {invalid ? (
            <pre role="alert" className="hb-rule-error">
              {matches.ruleError}
            </pre>
          ) : null}
          {hasMatches ? (
            <div className="hb-rule-preview">
              <ul aria-label={localize('view.preview')} className="hb-rule-preview-list">
                {matches.items.slice(0, 3).map((page) => (
                  <li key={page.id} className="hb-rule-preview-item">
                    {page.fileType === 'url' ? (
                      <Link2
                        aria-hidden
                        size={12}
                        strokeWidth={1.5}
                        className="shrink-0 text-faint"
                      />
                    ) : (
                      <FileText
                        aria-hidden
                        size={12}
                        strokeWidth={1.5}
                        className="shrink-0 text-faint"
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate text-body">{page.title}</span>
                    <span className="max-w-[38%] shrink-0 truncate font-metadata text-[11px] text-faint">
                      {webpageDomain(page.url) || localize('library.localSnapshot')}
                    </span>
                  </li>
                ))}
              </ul>
              {matches.items.length > 3 ? (
                <p className="hb-rule-preview-more">
                  {localize('view.previewMore', { count: matches.items.length - 3 })}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="hb-view-section">
          <h3 className="hb-view-label">{localize('view.starters')}</h3>
          <div className="hb-rule-starter-grid">
            {ruleStarters.map((starter) => {
              const Icon = starterIcons[starter.name];
              const active = trimmedRule === starter.rule;
              return (
                <button
                  type="button"
                  key={starter.name}
                  className={cx('hb-rule-starter', active && 'hb-rule-starter-active')}
                  aria-pressed={active}
                  title={starter.rule}
                  onClick={() => controller.applyStarter(starter)}
                >
                  <span className="hb-rule-starter-head">
                    <Icon
                      aria-hidden
                      size={13}
                      strokeWidth={1.6}
                      className={active ? 'shrink-0 text-accent' : 'shrink-0 text-muted'}
                    />
                    <span className="truncate">{localize(starter.name)}</span>
                  </span>
                  <code>{starter.rule.replaceAll('item.', '')}</code>
                </button>
              );
            })}
          </div>
        </section>

        <section className="hb-view-ai-bar">
          <div className="min-w-0 flex-1">
            <h3 className="hb-view-label">{localize('view.ai')}</h3>
            <p className="m-0 mt-0.5 text-[12px] leading-4 text-muted">{localize('view.aiHelp')}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void controller.copyPrompt()}>
            {copied ? <Check size={13} strokeWidth={1.7} /> : <Copy size={13} strokeWidth={1.5} />}
            {localize(copied ? 'common.copied' : 'view.copyPrompt')}
          </Button>
        </section>

        <details className="hb-view-reference">
          <summary className="hb-view-reference-summary">
            <ChevronRight
              aria-hidden
              size={14}
              strokeWidth={1.6}
              className="hb-view-reference-chevron"
            />
            <span>{localize('view.referenceSummary')}</span>
          </summary>
          <div className="hb-view-reference-body">
            <div>
              <div className="hb-view-reference-heading">{localize('view.fields')}</div>
              <div className="hb-view-reference-fields">
                {Object.entries(ruleFields).map(([key, type]) => (
                  <div key={key} className="hb-view-reference-field">
                    <code>{`item.${key}`}</code>
                    <span>{type}</span>
                  </div>
                ))}
              </div>
              <p className="m-0 mt-2 text-[12px] leading-[18px] text-muted">
                {localize('view.fieldNotes')}
              </p>
            </div>
            {otherReference.map(([label, body]) => (
              <div key={label} className="hb-view-reference-group">
                <div className="hb-view-reference-heading">{label}</div>
                <p className="m-0 text-[12px] leading-[18px] text-muted">{body}</p>
              </div>
            ))}
          </div>
        </details>

        {controller.error ? (
          <p role="alert" className="m-0 text-xs text-danger">
            {controller.error}
          </p>
        ) : null}
      </fieldset>
    </Dialog>
  );
}
