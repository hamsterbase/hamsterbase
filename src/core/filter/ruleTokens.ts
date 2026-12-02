import { localize, type MessageKey } from '@/base/locales/nls';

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
export function fail(
  code: RuleErrorCode,
  location: RuleLocation,
  key: MessageKey,
  value = '',
): never {
  throw new RuleFailure({
    code,
    location: { start: location.start, end: location.end },
    message: localize(key, { value }),
  });
}

export interface Token extends RuleLocation {
  readonly kind: 'identifier' | 'number' | 'string' | 'operator' | 'end';
  readonly text: string;
}

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const pattern =
    /\s+|[A-Za-z_$][\w$]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?|'(?:[^'\\\r\n]|\\[^\r\n])*'|"(?:[^"\\\r\n]|\\[^\r\n])*"|===|!==|==|!=|<=|>=|&&|\|\||[^\s]/gy;
  for (const match of source.matchAll(pattern)) {
    const raw = match[0];
    if (/^\s/.test(raw)) continue;
    const location = { start: match.index, end: match.index + raw.length };
    if (tokens.length >= 2048) fail('UNSUPPORTED_SYNTAX', location, 'rule.tooComplex');
    let kind: Token['kind'] = 'operator';
    let text = raw;
    if (/^[A-Za-z_$]/.test(raw)) kind = 'identifier';
    else if (/^\d|^\.\d/.test(raw)) kind = 'number';
    else if (/^['"]/.test(raw)) {
      if (raw.length < 2) fail('SYNTAX_ERROR', location, 'rule.string');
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
            return fail('UNSUPPORTED_SYNTAX', location, 'rule.escape', char);
        }
      });
    } else if (['==', '!=', '='].includes(raw)) {
      fail('INVALID_OPERATOR', location, 'rule.strict', raw === '!=' ? '!==' : '===');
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
      fail('UNSUPPORTED_SYNTAX', location, 'rule.unsupported', raw);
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
