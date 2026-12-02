import { Button, EmptyState } from '@hamsterbase/ui';
import hamsterEmptyState from '@/assets/hamster-empty-state-gray.png';
import { localize } from '@/base/locales/nls';
import type { ViewStatus } from '@/core/filter/evaluateSmartView';

export function FilterEmptyState({
  status,
  error,
  subtitle,
  illustration = false,
  compact = false,
  onEdit,
}: {
  readonly status: ViewStatus;
  readonly error?: string;
  readonly subtitle?: string;
  readonly illustration?: boolean;
  readonly compact?: boolean;
  readonly onEdit: () => void;
}) {
  const titles = {
    ok: 'view.noMatches',
    'unsupported-version': 'view.upgrade',
    'invalid-rule': 'view.invalid',
    'empty-rule': 'view.emptyBadge',
    'not-found': 'view.missing',
  } as const;
  const heading = localize(titles[status]);
  const hasSubtitle = Boolean(subtitle && !compact);
  return (
    <EmptyState
      size={compact ? 'sm' : 'md'}
      media={illustration ? <img alt="" src={hamsterEmptyState} /> : undefined}
      title={hasSubtitle ? heading : undefined}
      description={hasSubtitle ? subtitle : heading}
      action={
        !compact && status !== 'unsupported-version' && status !== 'not-found' ? (
          <Button variant={status === 'ok' ? 'secondary' : 'primary'} onClick={onEdit}>
            {localize(status === 'ok' ? 'view.editRuleShort' : 'view.editRule')}
          </Button>
        ) : undefined
      }
    >
      {error && !compact ? (
        <pre role="alert" className="hb-rule-error max-w-[440px]">
          {error}
        </pre>
      ) : null}
    </EmptyState>
  );
}
