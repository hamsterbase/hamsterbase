import {
  defaultNow,
  defaultTranslate,
  type DomainMessageKey,
  type DomainTranslatePort,
} from '../ports';
import {
  normalizeWebpageSort,
  sameWebpageSort,
  SMART_VIEW_SCHEMA_VERSION,
  sortCatalogEntries,
  type SmartView,
  type WebpageSort,
} from '../model/smartView';
import type { CatalogEntry, WebpageContent } from '../model/webpage';

export type WebpageRuleItem = WebpageContent & { readonly domain: string };

export const ruleFields = Object.freeze({
  title: 'string',
  url: 'string',
  domain: 'string',
  isRead: 'boolean',
  isOpened: 'boolean',
  isFavorite: 'boolean',
  tags: 'list',
  fileType: 'enum',
  size: 'number',
  createdAt: 'number',
  importedAt: 'number',
  updatedAt: 'number',
} as const satisfies Record<keyof WebpageRuleItem, string>);

export function webpageDomain(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.hostname.toLowerCase().replace(/^www\./, '')
      : '';
  } catch {
    return '';
  }
}

export function webpageRuleItem(entry: WebpageContent): WebpageRuleItem {
  return { ...entry, domain: webpageDomain(entry.url) };
}

export function ruleConstants(now: number) {
  return {
    NOW: now,
    TODAY: new Date(now).setHours(0, 0, 0, 0),
    HOUR: 3600000,
    DAY: 86400000,
    WEEK: 7 * 86400000,
    KB: 1024,
    MB: 1024 * 1024,
  };
}

/** 内置「待读」列表：没打开过，且最近 14 天内添加。 */
export function isToRead(
  entry: Pick<WebpageContent, 'isOpened' | 'importedAt'>,
  now = defaultNow(),
): boolean {
  const { TODAY, DAY } = ruleConstants(now);
  return !entry.isOpened && entry.importedAt >= TODAY - 14 * DAY;
}

export const ruleStarters = Object.freeze([
  Object.freeze({ name: 'view.starterFavorite', rule: 'item.isFavorite && !item.isRead' } as const),
  Object.freeze({
    name: 'view.starterRecent',
    rule: 'item.importedAt >= TODAY - 7 * DAY',
  } as const),
  Object.freeze({ name: 'view.starterUntagged', rule: 'item.tags.length === 0' } as const),
  Object.freeze({ name: 'view.starterDomain', rule: "item.domain === 'github.com'" } as const),
  Object.freeze({ name: 'view.starterMhtml', rule: "item.fileType === 'mhtml'" } as const),
  Object.freeze({ name: 'view.starterLarge', rule: 'item.size > 2 * MB' } as const),
] as const);

export type RuleErrorCode =
  | 'EMPTY_EXPRESSION'
  | 'SYNTAX_ERROR'
  | 'UNSUPPORTED_SYNTAX'
  | 'UNKNOWN_IDENTIFIER'
  | 'UNKNOWN_FIELD'
  | 'INVALID_MEMBER_ACCESS'
  | 'INVALID_METHOD'
  | 'INVALID_ARGUMENT'
  | 'INVALID_OPERATOR'
  | 'TYPE_MISMATCH'
  | 'INVALID_ENUM_VALUE'
  | 'INVALID_LOGICAL_OPERAND';

export interface RuleLocation {
  readonly start: number;
  readonly end: number;
}

export interface ParseError {
  readonly code: RuleErrorCode;
  readonly message: string;
  readonly location: RuleLocation;
}

export class RuleFailure extends Error {
  constructor(readonly diagnostic: ParseError) {
    super(diagnostic.message);
  }
}

function fail(
  translate: DomainTranslatePort,
  code: RuleErrorCode,
  location: RuleLocation,
  key: DomainMessageKey,
  value = '',
): never {
  throw new RuleFailure({
    code,
    location: { start: location.start, end: location.end },
    message: translate(key, { value }),
  });
}

export interface Token extends RuleLocation {
  readonly kind: 'identifier' | 'number' | 'string' | 'operator' | 'end';
  readonly text: string;
}

export function tokenizeRule(
  source: string,
  translate: DomainTranslatePort = defaultTranslate,
): Token[] {
  const tokens: Token[] = [];
  const pattern =
    /\s+|[A-Za-z_$][\w$]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?|'(?:[^'\\\r\n]|\\[^\r\n])*'|"(?:[^"\\\r\n]|\\[^\r\n])*"|===|!==|==|!=|<=|>=|&&|\|\||[^\s]/gy;
  for (const match of source.matchAll(pattern)) {
    const raw = match[0];
    if (/^\s/.test(raw)) continue;
    const location = { start: match.index, end: match.index + raw.length };
    if (tokens.length >= 2048) fail(translate, 'UNSUPPORTED_SYNTAX', location, 'rule.tooComplex');
    let kind: Token['kind'] = 'operator';
    let text = raw;
    if (/^[A-Za-z_$]/.test(raw)) kind = 'identifier';
    else if (/^\d|^\.\d/.test(raw)) kind = 'number';
    else if (/^['"]/.test(raw)) {
      if (raw.length < 2) fail(translate, 'SYNTAX_ERROR', location, 'rule.string');
      kind = 'string';
      text = raw.slice(1, -1).replace(/\\(.)/g, (_, char: string) => {
        switch (char) {
          case 'n':
            return '\n';
          case 'r':
            return '\r';
          case 't':
            return '\t';
          case '\\':
          case "'":
          case '"':
            return char;
          default:
            return fail(translate, 'UNSUPPORTED_SYNTAX', location, 'rule.escape', char);
        }
      });
    } else if (['==', '!=', '='].includes(raw)) {
      fail(translate, 'INVALID_OPERATOR', location, 'rule.strict', raw === '!=' ? '!==' : '===');
    } else if (
      ![
        '===',
        '!==',
        '<',
        '<=',
        '>',
        '>=',
        '&&',
        '||',
        '!',
        '+',
        '-',
        '*',
        '/',
        '(',
        ')',
        '.',
        ',',
      ].includes(raw)
    ) {
      fail(translate, 'UNSUPPORTED_SYNTAX', location, 'rule.unsupported', raw);
    }
    tokens.push({ ...location, kind, text });
  }
  tokens.push({ kind: 'end', text: '', start: source.length, end: source.length });
  return tokens;
}

export function renderRuleError(source: string, error: ParseError): string {
  const before = source.slice(0, error.location.start);
  const start = before.lastIndexOf('\n') + 1;
  const line = source.slice(start).split('\n')[0] ?? '';
  const column = error.location.start - start;
  const width = Math.max(
    1,
    Math.min(line.length - column, error.location.end - error.location.start),
  );
  return [error.message, line, before.slice(start).replace(/[^\t]/g, ' ') + '^'.repeat(width)].join(
    '\n',
  );
}

type Value = string | number | boolean | readonly string[];
type Kind = (typeof ruleFields)[keyof typeof ruleFields];

interface Expression {
  kind: Kind;
  read: (item: WebpageRuleItem) => Value;
  literal?: Value;
}

const PRECEDENCE: Readonly<Record<string, number>> = Object.freeze({
  '||': 1,
  '&&': 2,
  '===': 3,
  '!==': 3,
  '<': 4,
  '<=': 4,
  '>': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
});

function constant(kind: Kind, literal: Value): Expression {
  return { kind, literal, read: () => literal };
}

function hasOwnKey<T extends object>(target: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(target, key);
}

// 解析时只生成白名单字段读取器和运算闭包，规则文本不能访问宿主对象。
class RuleParser {
  private index = 0;
  clockConstant?: 'NOW' | 'TODAY';
  constructor(
    private readonly tokens: Token[],
    private readonly constants: ReturnType<typeof ruleConstants>,
    private readonly translate: DomainTranslatePort,
  ) {}

  private get current(): Token {
    return this.tokens[this.index]!;
  }

  private take(): Token {
    return this.tokens[this.index++]!;
  }

  private accept(value: string): boolean {
    if (this.current.kind !== 'operator' || this.current.text !== value) return false;
    this.take();
    return true;
  }

  private expect(value: string): void {
    if (!this.accept(value))
      fail(this.translate, 'SYNTAX_ERROR', this.current, 'rule.expected', value);
  }

  private checkBoolean(expr: Expression, token: Token): void {
    if (expr.kind !== 'boolean') {
      fail(this.translate, 'INVALID_LOGICAL_OPERAND', token, 'rule.boolean');
    }
  }

  parse(): (item: WebpageRuleItem) => boolean {
    const first = this.current;
    if (first.kind === 'end') fail(this.translate, 'EMPTY_EXPRESSION', first, 'rule.empty');
    const expr = this.expression(1, 0);
    if (this.current.kind !== 'end') {
      fail(this.translate, 'SYNTAX_ERROR', this.current, 'rule.unexpected', this.current.text);
    }
    this.checkBoolean(expr, first);
    return (item) => expr.read(item) === true;
  }

  private expression(minimum: number, depth: number): Expression {
    let left = this.primary(depth);
    while (this.current.kind === 'operator') {
      const priority: number = PRECEDENCE[this.current.text] ?? 0;
      if (priority < minimum) break;
      const operator = this.take();
      const right = this.expression(priority + 1, depth + 1);
      left = this.binary(operator, left, right);
    }
    return left;
  }

  private primary(depth: number): Expression {
    const token = this.current;
    if (depth > 100) fail(this.translate, 'UNSUPPORTED_SYNTAX', token, 'rule.tooComplex');
    if (this.accept('(')) {
      const expr = this.expression(1, depth + 1);
      this.expect(')');
      return expr;
    }
    if (this.accept('!')) {
      const inner = this.primary(depth + 1);
      this.checkBoolean(inner, token);
      return { kind: 'boolean', read: (item) => !inner.read(item) };
    }
    if (this.accept('+') || this.accept('-')) {
      const inner = this.primary(depth + 1);
      if (typeof inner.literal !== 'number') {
        fail(this.translate, 'TYPE_MISMATCH', token, 'rule.numeric');
      }
      return constant('number', token.text === '-' ? -inner.literal : inner.literal);
    }
    if (token.kind === 'end' || token.kind === 'operator') {
      fail(this.translate, 'SYNTAX_ERROR', token, 'rule.expression');
    }
    this.take();
    if (token.kind === 'number') return constant('number', Number(token.text));
    if (token.kind === 'string') return constant('string', token.text);
    if (token.text === 'true' || token.text === 'false') {
      return constant('boolean', token.text === 'true');
    }
    if (hasOwnKey(this.constants, token.text)) {
      if (token.text === 'NOW' || (token.text === 'TODAY' && !this.clockConstant)) {
        this.clockConstant = token.text;
      }
      return constant('number', this.constants[token.text]);
    }
    if (token.text !== 'item') {
      fail(this.translate, 'UNKNOWN_IDENTIFIER', token, 'rule.identifier', token.text);
    }
    this.expect('.');
    const field = this.take();
    if (field.kind !== 'identifier' || !hasOwnKey(ruleFields, field.text)) {
      fail(this.translate, 'UNKNOWN_FIELD', field, 'rule.field', field.text);
    }
    const key = field.text;
    return this.member({ kind: ruleFields[key], read: (item) => item[key] }, false);
  }

  private member(expr: Expression, lowered: boolean): Expression {
    if (!this.accept('.')) return expr;
    const name = this.take();
    if (name.kind !== 'identifier') {
      fail(this.translate, 'INVALID_MEMBER_ACCESS', name, 'rule.member', name.text);
    }
    if (expr.kind === 'list' && name.text === 'length') {
      if (this.current.text === '(') {
        fail(this.translate, 'INVALID_METHOD', name, 'rule.method', name.text);
      }
      return { kind: 'number', read: (item) => (expr.read(item) as readonly string[]).length };
    }
    if (!this.accept('(')) {
      fail(this.translate, 'INVALID_MEMBER_ACCESS', name, 'rule.member', name.text);
    }
    if (expr.kind === 'string' && name.text === 'toLowerCase' && !lowered) {
      if (!this.accept(')')) fail(this.translate, 'INVALID_ARGUMENT', this.current, 'rule.noArgs');
      return this.member(
        { kind: 'string', read: (item) => (expr.read(item) as string).toLowerCase() },
        true,
      );
    }
    const method = name.text;
    if (
      !(expr.kind === 'string' && ['includes', 'startsWith', 'endsWith'].includes(method)) &&
      !(expr.kind === 'list' && method === 'includes')
    ) {
      fail(this.translate, 'INVALID_METHOD', name, 'rule.method', method);
    }
    const arg = this.take();
    if (arg.kind !== 'string' || !this.accept(')')) {
      fail(this.translate, 'INVALID_ARGUMENT', arg, 'rule.stringArg');
    }
    return {
      kind: 'boolean',
      read: (item) => {
        const value = expr.read(item) as string | readonly string[];
        if (method === 'includes') return value.includes(arg.text);
        return method === 'startsWith'
          ? (value as string).startsWith(arg.text)
          : (value as string).endsWith(arg.text);
      },
    };
  }

  private binary(token: Token, left: Expression, right: Expression): Expression {
    const op = token.text;
    if (op === '&&' || op === '||') {
      this.checkBoolean(left, token);
      this.checkBoolean(right, token);
      return {
        kind: 'boolean',
        read: (item) =>
          op === '&&'
            ? Boolean(left.read(item) && right.read(item))
            : Boolean(left.read(item) || right.read(item)),
      };
    }
    if (['+', '-', '*', '/'].includes(op)) {
      const a = left.literal;
      const b = right.literal;
      if (typeof a !== 'number' || typeof b !== 'number') {
        fail(this.translate, 'TYPE_MISMATCH', token, 'rule.numeric');
      }
      return constant(
        'number',
        op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b,
      );
    }
    if (op === '===' || op === '!==') {
      if (left.kind === 'enum' && right.kind === 'string') {
        if (!['html', 'mhtml', 'webarchive', 'url'].includes(String(right.literal))) {
          fail(this.translate, 'INVALID_ENUM_VALUE', token, 'rule.enum');
        }
      } else if (left.kind === 'list' || right.kind !== left.kind) {
        fail(this.translate, 'TYPE_MISMATCH', token, 'rule.type');
      }
      if (right.literal === undefined) fail(this.translate, 'TYPE_MISMATCH', token, 'rule.literal');
      return {
        kind: 'boolean',
        read: (item) => (left.read(item) === right.literal) === (op === '==='),
      };
    }
    const b = right.literal;
    if (left.kind !== 'number' || typeof b !== 'number') {
      fail(this.translate, 'TYPE_MISMATCH', token, 'rule.numeric');
    }
    return {
      kind: 'boolean',
      read: (item) => {
        const a = left.read(item) as number;
        switch (op) {
          case '<':
            return a < b;
          case '<=':
            return a <= b;
          case '>':
            return a > b;
          default:
            return a >= b;
        }
      },
    };
  }
}

export type WebpageRuleResult =
  | { success: true; fn: (item: WebpageRuleItem) => boolean; clockConstant?: 'NOW' | 'TODAY' }
  | { success: false; error: ParseError };

export function compileWebpageRule(
  source: string,
  now = defaultNow(),
  translate: DomainTranslatePort = defaultTranslate,
): WebpageRuleResult {
  try {
    const parser = new RuleParser(tokenizeRule(source, translate), ruleConstants(now), translate);
    const fn = parser.parse();
    return { success: true, fn, clockConstant: parser.clockConstant };
  } catch (error) {
    if (error instanceof RuleFailure) return { success: false, error: error.diagnostic };
    throw error;
  }
}

export type ViewStatus = 'ok' | 'empty-rule' | 'invalid-rule' | 'unsupported-version' | 'not-found';

export interface ViewMatches {
  status: ViewStatus;
  items: readonly CatalogEntry[];
  ruleError?: string;
  refreshAt?: number;
}

export function evaluateSmartView(
  view: Pick<SmartView, 'schemaVersion' | 'rule' | 'sortBy' | 'sortOrder'>,
  items: readonly CatalogEntry[],
  now = defaultNow(),
  translate: DomainTranslatePort = defaultTranslate,
): ViewMatches {
  if (view.schemaVersion > SMART_VIEW_SCHEMA_VERSION) {
    return { status: 'unsupported-version', items: [] };
  }
  const compiled = compileWebpageRule(view.rule, now, translate);
  if (!compiled.success) {
    return {
      status: compiled.error.code === 'EMPTY_EXPRESSION' ? 'empty-rule' : 'invalid-rule',
      ruleError: renderRuleError(view.rule, compiled.error),
      items: [],
    };
  }
  let refreshAt: number | undefined;
  if (items.length > 0) {
    if (compiled.clockConstant === 'NOW') refreshAt = now - (now % 1000) + 1000;
    if (compiled.clockConstant === 'TODAY') refreshAt = new Date(now).setHours(24, 0, 0, 0);
  }
  const matched = items.filter((entry) => compiled.fn(webpageRuleItem(entry)));
  const sorted =
    view.sortBy !== undefined || view.sortOrder !== undefined
      ? sortCatalogEntries(
          matched,
          normalizeWebpageSort({ field: view.sortBy, direction: view.sortOrder }),
        )
      : matched;
  return {
    status: 'ok',
    items: sorted,
    refreshAt,
  };
}

/** 一次待读浏览按进入时的顺序保留成员。暂存已删除行的排序值，供撤销恢复。 */
export class ToReadSnapshot {
  private rows: CatalogEntry[];

  constructor(
    items: readonly CatalogEntry[],
    private sort: WebpageSort,
    currentId?: string,
    now = defaultNow(),
  ) {
    this.rows = sortCatalogEntries(
      items.filter((item) => isToRead(item, now) || item.id === currentId),
      sort,
    );
  }

  contains(id: string): boolean {
    return this.rows.some((item) => item.id === id);
  }

  update(items: readonly CatalogEntry[], sort: WebpageSort, removeRead = false): CatalogEntry[] {
    const byId = new Map(items.map((item) => [item.id, item]));
    this.rows = this.rows.map((row) => byId.get(row.id) ?? row);
    if (removeRead) this.rows = this.rows.filter((row) => !row.isRead);
    if (!sameWebpageSort(this.sort, sort)) {
      this.sort = sort;
      this.rows = sortCatalogEntries(this.rows, sort);
    }
    return this.rows.filter((row) => byId.has(row.id));
  }
}
