import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const accountSettingsStyles = {
  Section: 'min-w-0',
  SectionTitle: 'm-0 mb-3 ps-4 font-ui text-ui-body font-medium leading-[normal] text-body',
  Card: 'rounded-(--hub-radius-card) bg-surface p-4 shadow-[var(--hb-control-shadow)]',
  StatusPillUnlocked: cx(
    font.UiSmall,
    'inline-flex h-6 items-center gap-1 rounded-full bg-success/12 px-2.5 font-medium text-success',
  ),
  StatusPillLocked: cx(
    font.UiSmall,
    'inline-flex h-6 items-center rounded-full bg-soft px-2.5 font-medium text-muted',
  ),
  PrimaryLink:
    'inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-accent px-3 font-ui text-label font-medium text-accent-contrast no-underline shadow-[var(--hb-panel-shadow)] transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
  AccountIdRow: 'flex min-w-0 items-center gap-1.5',
  AccountIdValue:
    'max-w-[320px] min-w-0 select-all wrap-anywhere text-right font-metadata text-xs leading-4 text-body',
  CredentialsHeader: 'mb-4 flex flex-wrap items-center justify-between gap-3',
  CredentialsHint: cx(font.UiSmall, 'm-0 min-w-0 flex-1 text-muted'),
  CredentialsFooter: 'ml-auto flex items-center gap-2',
} as const;
