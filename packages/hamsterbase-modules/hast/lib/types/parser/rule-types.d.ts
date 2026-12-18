export interface RuleMeta {
    name: string;
    order?: number;
    hosts?: string[];
    pathPrefixes?: string[];
    requiredClasses?: {
        all?: string[];
        any?: string[];
    };
    swastRules?: string[];
}
export type RuleKind = 'swast' | 'base' | 'components' | 'templates';
export interface RuleEntry<T> {
    id: string;
    kind: RuleKind;
    meta: RuleMeta;
    rule: T;
}
export interface RuleHit {
    id: string;
    converted: number;
    dropped: number;
}
export interface Diagnostic {
    ruleId?: string;
    path?: string;
    message: string;
    incomplete?: boolean;
}
export declare function normalizeHost(host: string): string;
export declare function compareRules(a: Pick<RuleEntry<unknown>, 'kind' | 'meta' | 'id'>, b: Pick<RuleEntry<unknown>, 'kind' | 'meta' | 'id'>): number;
