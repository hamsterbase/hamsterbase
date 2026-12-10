import { ArrowUpRight } from 'lucide-react';
import { trackEvent } from '../analytics';
import { formatMessage, type SupportedLocale } from '../i18n/messages';

interface CornerCtaProps {
  readonly locale: SupportedLocale;
}

export function CornerCta({ locale }: CornerCtaProps) {
  return (
    <a
      className="hast-corner-cta"
      href={formatMessage(locale, 'cta.link')}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackEvent('click-link', { target: 'cta' })}
    >
      <span className="hast-corner-cta-dot" aria-hidden="true" />
      <span className="hast-corner-cta-body">
        <span className="hast-corner-cta-text">{formatMessage(locale, 'cta.text')}</span>
        <span className="hast-corner-cta-highlights">
          {formatMessage(locale, 'cta.highlights')}
        </span>
      </span>
      <ArrowUpRight className="hast-corner-cta-arrow" size={14} aria-hidden="true" />
    </a>
  );
}
