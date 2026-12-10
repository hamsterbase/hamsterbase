import { hasOwn } from '@/base/utils/hasOwn';
import { fail, RuleFailure, tokenize, type ParseError, type Token } from './ruleTokens';
import { ruleConstants, ruleFields, type WebpageRuleItem } from './webpageRules';

type Value = string | number | boolean | readonly string[];
type Kind = (typeof ruleFields)[keyof typeof ruleFields];
interface Expression {
  kind: Kind;
  read: (item: WebpageRuleItem) => Value;
  literal?: Value;
}
const precedence = new Map<string, number>([
  ['||', 1],
  ['&&', 2],
  ['===', 3],
  ['!==', 3],
  ['<', 4],
  ['<=', 4],
  ['>', 4],
  ['>=', 4],
  ['+', 5],
  ['-', 5],
  ['*', 6],
  ['/', 6],
] as const);
function constant(kind: Kind, literal: Value): Expression {
  return { kind, literal, read: () => literal };
}
function checkBoolean(expr: Expression, token: Token): void {
  if (expr.kind !== 'boolean') fail('INVALID_LOGICAL_OPERAND', token, 'rule.boolean');
}

// 解析时只生成白名单字段读取器和运算闭包，规则文本不能访问宿主对象。
class RuleParser {
  private index = 0;
  clockConstant?: 'NOW' | 'TODAY';
  constructor(
    private readonly tokens: Token[],
    private readonly constants: ReturnType<typeof ruleConstants>,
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
    if (!this.accept(value)) fail('SYNTAX_ERROR', this.current, 'rule.expected', value);
  }
  parse(): (item: WebpageRuleItem) => boolean {
    const first = this.current;
    if (first.kind === 'end') fail('EMPTY_EXPRESSION', first, 'rule.empty');
    const expr = this.expression(1, 0);
    if (this.current.kind !== 'end')
      fail('SYNTAX_ERROR', this.current, 'rule.unexpected', this.current.text);
    checkBoolean(expr, first);
    return (item) => expr.read(item) === true;
  }
  private expression(minimum: number, depth: number): Expression {
    let left = this.primary(depth);
    while (this.current.kind === 'operator') {
      const priority: number = precedence.get(this.current.text) ?? 0;
      if (priority < minimum) break;
      const operator = this.take();
      const right = this.expression(priority + 1, depth + 1);
      left = this.binary(operator, left, right);
    }
    return left;
  }
  private primary(depth: number): Expression {
    const token = this.current;
    if (depth > 100) fail('UNSUPPORTED_SYNTAX', token, 'rule.tooComplex');
    if (this.accept('(')) {
      const expr = this.expression(1, depth + 1);
      this.expect(')');
      return expr;
    }
    if (this.accept('!')) {
      const inner = this.primary(depth + 1);
      checkBoolean(inner, token);
      return { kind: 'boolean', read: (item) => !inner.read(item) };
    }
    if (this.accept('+') || this.accept('-')) {
      const inner = this.primary(depth + 1);
      if (typeof inner.literal !== 'number') fail('TYPE_MISMATCH', token, 'rule.numeric');
      return constant('number', token.text === '-' ? -inner.literal : inner.literal);
    }
    if (token.kind === 'end' || token.kind === 'operator')
      fail('SYNTAX_ERROR', token, 'rule.expression');
    this.take();
    if (token.kind === 'number') return constant('number', Number(token.text));
    if (token.kind === 'string') return constant('string', token.text);
    if (token.text === 'true' || token.text === 'false')
      return constant('boolean', token.text === 'true');
    if (hasOwn(this.constants, token.text)) {
      if (token.text === 'NOW' || (token.text === 'TODAY' && !this.clockConstant))
        this.clockConstant = token.text;
      return constant('number', this.constants[token.text as keyof typeof this.constants]);
    }
    if (token.text !== 'item') fail('UNKNOWN_IDENTIFIER', token, 'rule.identifier', token.text);
    this.expect('.');
    const field = this.take();
    if (field.kind !== 'identifier' || !hasOwn(ruleFields, field.text))
      fail('UNKNOWN_FIELD', field, 'rule.field', field.text);
    const key = field.text as keyof WebpageRuleItem;
    return this.member({ kind: ruleFields[key], read: (item) => item[key] }, false);
  }
  private member(expr: Expression, lowered: boolean): Expression {
    if (!this.accept('.')) return expr;
    const name = this.take();
    if (name.kind !== 'identifier') fail('INVALID_MEMBER_ACCESS', name, 'rule.member', name.text);
    if (expr.kind === 'list' && name.text === 'length') {
      if (this.current.text === '(') fail('INVALID_METHOD', name, 'rule.method', name.text);
      return { kind: 'number', read: (item) => (expr.read(item) as readonly string[]).length };
    }
    if (!this.accept('(')) fail('INVALID_MEMBER_ACCESS', name, 'rule.member', name.text);
    if (expr.kind === 'string' && name.text === 'toLowerCase' && !lowered) {
      if (!this.accept(')')) fail('INVALID_ARGUMENT', this.current, 'rule.noArgs');
      return this.member(
        { kind: 'string', read: (item) => (expr.read(item) as string).toLowerCase() },
        true,
      );
    }
    const method = name.text;
    if (
      !(expr.kind === 'string' && ['includes', 'startsWith', 'endsWith'].includes(method)) &&
      !(expr.kind === 'list' && method === 'includes')
    )
      fail('INVALID_METHOD', name, 'rule.method', method);
    const arg = this.take();
    if (arg.kind !== 'string' || !this.accept(')')) fail('INVALID_ARGUMENT', arg, 'rule.stringArg');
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
      checkBoolean(left, token);
      checkBoolean(right, token);
      return {
        kind: 'boolean',
        read: (item) =>
          op === '&&'
            ? Boolean(left.read(item) && right.read(item))
            : Boolean(left.read(item) || right.read(item)),
      };
    }
    if (['+', '-', '*', '/'].includes(op)) {
      const a = left.literal,
        b = right.literal;
      if (typeof a !== 'number' || typeof b !== 'number')
        fail('TYPE_MISMATCH', token, 'rule.numeric');
      return constant(
        'number',
        op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b,
      );
    }
    if (op === '===' || op === '!==') {
      if (left.kind === 'enum' && right.kind === 'string') {
        if (!['html', 'mhtml', 'webarchive', 'url'].includes(String(right.literal)))
          fail('INVALID_ENUM_VALUE', token, 'rule.enum');
      } else if (left.kind === 'list' || right.kind !== left.kind)
        fail('TYPE_MISMATCH', token, 'rule.type');
      if (right.literal === undefined) fail('TYPE_MISMATCH', token, 'rule.literal');
      return {
        kind: 'boolean',
        read: (item) => (left.read(item) === right.literal) === (op === '==='),
      };
    }
    const b = right.literal;
    if (left.kind !== 'number' || typeof b !== 'number')
      fail('TYPE_MISMATCH', token, 'rule.numeric');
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
export function compileWebpageRule(source: string, now = Date.now()): WebpageRuleResult {
  try {
    const parser = new RuleParser(tokenize(source), ruleConstants(now));
    const fn = parser.parse();
    return { success: true, fn, clockConstant: parser.clockConstant };
  } catch (error) {
    if (error instanceof RuleFailure) return { success: false, error: error.diagnostic };
    throw error;
  }
}
