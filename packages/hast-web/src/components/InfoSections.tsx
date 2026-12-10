import { useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import { trackEvent } from '../analytics';
import { formatMessage, type SupportedLocale } from '../i18n/messages';

const FAQ_IDS = [
  'upload',
  'formats',
  'markdown',
  'export',
  'quality',
  'account',
  'hamsterbase',
] as const;

export type FaqId = (typeof FAQ_IDS)[number];

const FAQ_JSONLD_ID = 'hast-faq-jsonld';

function getFaqEntries(locale: SupportedLocale) {
  const params = { entry: formatMessage(locale, 'report.entry') };
  return FAQ_IDS.map((id) => ({
    id,
    question: formatMessage(locale, `faq.${id}.q` as const),
    answer: formatMessage(locale, `faq.${id}.a` as const, params),
  }));
}

interface InfoSectionsProps {
  readonly locale: SupportedLocale;
}

export function InfoSections({ locale }: InfoSectionsProps) {
  const faqs = getFaqEntries(locale);

  useEffect(() => {
    const data = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: getFaqEntries(locale).map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    };
    let script = document.getElementById(FAQ_JSONLD_ID);
    if (!script) {
      script = document.createElement('script');
      script.id = FAQ_JSONLD_ID;
      script.setAttribute('type', 'application/ld+json');
      document.head.append(script);
    }
    script.textContent = JSON.stringify(data);
  }, [locale]);

  return (
    <div className="hast-info">
      <div className="hast-info-inner">
        <section id="faq" className="hast-info-section" aria-labelledby="hast-faq-title">
          <h2 id="hast-faq-title" className="hast-info-heading">
            {formatMessage(locale, 'faq.title')}
          </h2>
          <div className="hast-faq-list">
            {faqs.map((item) => (
              <details
                key={item.id}
                className="hast-faq-item"
                onToggle={(event) => {
                  if (event.currentTarget.open) trackEvent('open-faq', { question: item.id });
                }}
              >
                <summary>
                  <h3 className="hast-faq-question">{item.question}</h3>
                  <ChevronDown className="hast-faq-chevron" size={16} aria-hidden="true" />
                </summary>
                <p className="hast-faq-answer">{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
