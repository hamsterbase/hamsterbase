import type { RuleEntry, RuleKind, RuleMeta } from './rule-types.js';
import type { RastRuleWithId } from './rast/rule.js';
import type { RuleParser } from './swast/parser/rules.js';
export interface RuleCandidate {
    id: string;
    kind: RuleKind;
    meta: RuleMeta;
}
export interface RuleProvider {
    candidates(url: string): RuleCandidate[];
    swast(id: string): Promise<RuleEntry<RuleParser>>;
    content(swastRule?: string): Promise<RastRuleWithId[]>;
}
