import { localize } from '@/base/locales/nls';
import { ruleFields, ruleStarters } from '@hamsterbase/domain';

export function ruleReference() {
  return [
    [
      localize('view.fields'),
      Object.entries(ruleFields)
        .map(([key, type]) => 'item.' + key + ': ' + type)
        .join(', ') +
        '\n' +
        localize('view.fieldNotes'),
    ],
    [localize('view.constants'), localize('view.constantNotes')],
    [localize('view.operators'), localize('view.operatorNotes')],
    [localize('view.methods'), localize('view.methodNotes')],
  ] as const;
}

export function smartViewAiPrompt(): string {
  return [
    localize('view.promptTask'),
    ...ruleReference().map(([label, body]) => label + '\n' + body),
    ...ruleStarters.map((s) => localize(s.name) + ' → ' + s.rule),
    "item.title.toLowerCase().includes('react')",
    localize('view.promptOutput'),
  ].join('\n\n');
}
