import type { RuleEntry } from '../rule-types.js';
import type { RuleContext } from './context.js';
import type { RastElement } from './types.js';
export type RuleResult = {
    kind: 'unmatched';
} | {
    kind: 'converted';
    nodes: RastElement[];
} | {
    kind: 'dropped';
};
export interface RastRule {
    handlers: Record<string, (context: RuleContext) => RuleResult>;
}
export type RastRuleWithId = RuleEntry<RastRule>;
export declare const unmatched: () => RuleResult;
export declare const dropped: () => RuleResult;
export declare const converted: (...nodes: RastElement[]) => RuleResult;
