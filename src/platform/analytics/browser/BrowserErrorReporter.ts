import {
  formatErrorText,
  isFetchNetworkTypeError,
  setCaughtRuntimeErrorObserver,
} from '@/base/utils/error';
import type { AnalyticsPlatform } from '../common/analytics';
import { setFrontendErrorHandler, type FrontendErrorSource } from '../common/errorReporter';
import { isAnalyticsEnabled, setAnalyticsDefault } from './analyticsPreference';
import {
  anonymizeErrorRoute,
  compileRouteTemplates,
  isSupportedWebAnalyticsLocation,
  type CompiledRoutes,
} from './routeTemplate';

const SENTRY_DSN =
  'https://c5f60c51f3efaa8247de0ad804ef0622@o4512564091944960.ingest.us.sentry.io/4512564094042112';
const SENTRY_ENVELOPE_URL =
  'https://o4512564091944960.ingest.us.sentry.io/api/4512564094042112/envelope/?sentry_key=c5f60c51f3efaa8247de0ad804ef0622&sentry_version=7';
const MAX_REPORTED_FINGERPRINTS = 20;
const MAX_STACK_FRAMES = 40;
const MAX_COMPONENT_STACK_LENGTH = 1024;
const KEEPALIVE_MAX_BYTES = 16_384;

const STANDARD_ERROR_TYPE =
  /^(?:Error|UnhandledRejection|[A-Z][A-Za-z0-9]{0,40}(?:Error|Exception))$/;
const SAFE_PROP_KEY = /^(?![0-9a-f]{8,}$)(?!(?:.*[0-9]){3})[A-Za-z_$][A-Za-z0-9_$]{0,31}$/i;
const IDENT_CHAIN = '[A-Za-z_$][\\w$]{0,47}(?:\\.[A-Za-z_$][\\w$]{0,47}){0,6}';
const IS_NOT_TEMPLATE = new RegExp(
  `^(${IDENT_CHAIN}) is (not a function|not a constructor|not iterable|not async iterable|not an object|not defined|undefined|null)\\b`,
  'i',
);
const WEBKIT_EVAL_TEMPLATE = new RegExp(
  `^(undefined|null) is not an object \\(evaluating '(${IDENT_CHAIN})(?:\\([^()]*\\))?'\\)`,
  'i',
);
const WEBKIT_VAR_TEMPLATE = /^Can't find variable: ([A-Za-z_$][\w$]{0,47})$/i;
const V8_PROP_TEMPLATE =
  /^Cannot (read|set) propert(?:y|ies) of (undefined|null)(?: \((reading|setting) '([^']*)'\))?/i;
const V8_LEGACY_PROP_TEMPLATE = /^Cannot read property '([^']*)' of (undefined|null)/i;
const GECKO_PROP_TEMPLATE = /^can't access property ["']([^"']*)["'], .+ is (undefined|null)/i;
const DOM_EXECUTE_TEMPLATE =
  /^Failed to execute '([A-Za-z_$][\w$]{0,47})' on '([A-Za-z_$][\w$]{0,47})'/i;

interface SentryStackFrame {
  readonly filename: string;
  readonly abs_path?: string;
  readonly function: string;
  readonly lineno?: number;
  readonly colno?: number;
  readonly in_app: boolean;
}

interface ActiveReporterContext {
  readonly platform: AnalyticsPlatform;
  readonly version?: string;
  readonly routes: CompiledRoutes;
}

let listenersInstalled = false;
let activeContext: ActiveReporterContext | undefined;
const reportedFingerprints = new Set<string>();

function sanitizeKey(rawKey: string): string {
  return SAFE_PROP_KEY.test(rawKey) && SAFE_PROP_KEY.test(rawKey.replace(/_/g, ''))
    ? rawKey
    : '<key>';
}

function sanitizeChain(chain: string): string {
  return chain
    .split('.')
    .map((part) => (SAFE_PROP_KEY.test(part) ? part : '<key>'))
    .join('.');
}

/**
 * 仅保留无隐私的已知运行时报错模板与纯程序标识符；
 * 动态字典键替换为 `<key>`，自由文本降级为 `<redacted>`。
 */
export function extractSafeErrorSummary(rawMessage: string, source?: FrontendErrorSource): string {
  const msg = rawMessage.replace(/\s+/g, ' ').trim();
  if (!msg) return '<redacted>';

  const reactMatch = /Minified React error #(\d+)/i.exec(msg);
  if (reactMatch?.[1]) return `Minified React error #${reactMatch[1]}`;

  const v8Prop = V8_PROP_TEMPLATE.exec(msg);
  if (v8Prop) {
    const suffix =
      v8Prop[3] && v8Prop[4] !== undefined ? ` (${v8Prop[3]} '${sanitizeKey(v8Prop[4])}')` : '';
    return `Cannot ${v8Prop[1]} properties of ${v8Prop[2]}${suffix}`;
  }

  const v8Legacy = V8_LEGACY_PROP_TEMPLATE.exec(msg);
  if (v8Legacy && v8Legacy[1] !== undefined) {
    return `Cannot read property '${sanitizeKey(v8Legacy[1])}' of ${v8Legacy[2]}`;
  }

  const isNot = IS_NOT_TEMPLATE.exec(msg);
  if (isNot?.[1]) return `${sanitizeChain(isNot[1])} is ${isNot[2]}`;

  const webkitEval = WEBKIT_EVAL_TEMPLATE.exec(msg);
  if (webkitEval?.[2]) {
    return `${webkitEval[1]} is not an object (evaluating '${sanitizeChain(webkitEval[2])}')`;
  }
  if (/^(undefined|null) is not an object\b/i.test(msg)) {
    return msg.toLowerCase().startsWith('null')
      ? 'null is not an object'
      : 'undefined is not an object';
  }

  const webkitVar = WEBKIT_VAR_TEMPLATE.exec(msg);
  if (webkitVar?.[1]) return `Can't find variable: ${sanitizeKey(webkitVar[1])}`;

  const geckoProp = GECKO_PROP_TEMPLATE.exec(msg);
  if (geckoProp && geckoProp[1] !== undefined) {
    return `can't access property "${sanitizeKey(geckoProp[1])}" of ${geckoProp[2]}`;
  }

  const domExec = DOM_EXECUTE_TEMPLATE.exec(msg);
  if (domExec) return `Failed to execute '${domExec[1]}' on '${domExec[2]}'`;

  for (const [pattern, label] of [
    [/^Maximum call stack size exceeded\b/i, 'Maximum call stack size exceeded'],
    [
      /^Cannot convert undefined or null to object\b/i,
      'Cannot convert undefined or null to object',
    ],
    [/^Cannot convert object to primitive value\b/i, 'Cannot convert object to primitive value'],
    [/^Assignment to constant variable\b/i, 'Assignment to constant variable'],
    [/^Illegal invocation\b/i, 'Illegal invocation'],
    [/^Invalid array length\b/i, 'Invalid array length'],
    [/^Out of memory\b/i, 'Out of memory'],
    [/^Invalid header value\b/i, 'Invalid header value'],
    [
      /^(?:Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module)\b/i,
      'Failed to load dynamically imported module',
    ],
    [/^Unable to preload CSS\b/i, 'Unable to preload CSS'],
    [/quota.*exceeded/i, 'Quota exceeded'],
    [/^(?:unreachable|wasm trap)\b/i, 'WebAssembly trap'],
  ] as const) {
    if (pattern.test(msg)) return label;
  }

  if (source === 'startup' && /(?:#root\b|mount node|挂载节点)/i.test(msg)) {
    return 'Mount root element missing';
  }
  return '<redacted>';
}

function sanitizeComponentStack(raw: string): string {
  const lines: string[] = [];
  for (const rawLine of raw.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const match =
      /^at\s+([A-Za-z_$][\w$.]{0,80})(?:$|\s|\()/.exec(trimmed) ??
      /^(?:in\s+)?([A-Za-z_$][\w$.]{0,80})(?:@|\s|$)/.exec(trimmed);
    if (match?.[1]) {
      lines.push(`at ${match[1]}`);
      if (lines.length >= 25) break;
    }
  }
  return lines.join('\n').slice(0, MAX_COMPONENT_STACK_LENGTH);
}

function sanitizeFrameFile(rawFile: string): {
  readonly filename: string;
  readonly absPath?: string;
  readonly inApp: boolean;
} {
  if (
    !rawFile ||
    rawFile === '<anonymous>' ||
    rawFile === '[native code]' ||
    rawFile === 'native'
  ) {
    return { filename: rawFile || '<anonymous>', inApp: false };
  }
  const stripped = rawFile.split(/[?#]/, 1)[0] ?? rawFile;
  const direct = /^\/(assets\/[A-Za-z0-9._-]+\.(?:m?js|cjs))$/i.exec(stripped);
  if (direct?.[1]) return { filename: direct[1], absPath: `app:///${direct[1]}`, inApp: true };

  if (/^file:/i.test(stripped)) {
    const fileMatch = /\/(?:dist|dist-mobile|web)\/(assets\/[A-Za-z0-9._-]+\.(?:m?js|cjs))$/i.exec(
      stripped,
    );
    if (fileMatch?.[1]) {
      return { filename: fileMatch[1], absPath: `app:///${fileMatch[1]}`, inApp: true };
    }
    return { filename: '<script>', absPath: 'app:///<script>', inApp: false };
  }

  try {
    const parsed = new URL(stripped);
    const sameAppOrigin =
      (parsed.protocol === 'hamsterbase:' && parsed.host === 'app') ||
      (parsed.protocol === 'capacitor:' && parsed.host === 'localhost') ||
      (window.location.origin !== 'null' && parsed.origin === window.location.origin);
    const assetMatch = /^\/(assets\/[A-Za-z0-9._-]+\.(?:m?js|cjs))$/i.exec(parsed.pathname);
    if (sameAppOrigin && assetMatch?.[1]) {
      return { filename: assetMatch[1], absPath: `app:///${assetMatch[1]}`, inApp: true };
    }
  } catch {
    // 非 URL 帧统一降级为脚本占位符。
  }
  return { filename: '<script>', absPath: 'app:///<script>', inApp: false };
}

function parseSingleStackLine(line: string):
  | {
      readonly fn: string;
      readonly rawFile: string;
      readonly lineno?: number;
      readonly colno?: number;
    }
  | undefined {
  const trimmed = line.trim();
  if (!trimmed) return undefined;

  let fn = '<anonymous>';
  let location = '';
  if (trimmed.startsWith('at ')) {
    const body = trimmed.slice(3).trim();
    const parenIndex = body.lastIndexOf(' (');
    if (parenIndex !== -1 && body.endsWith(')')) {
      fn = body.slice(0, parenIndex).trim() || '<anonymous>';
      location = body.slice(parenIndex + 2, -1).trim();
    } else {
      location = body;
    }
  } else {
    const atSignIndex = trimmed.indexOf('@');
    if (atSignIndex === -1) return undefined;
    fn = trimmed.slice(0, atSignIndex).trim() || '<anonymous>';
    if (fn.includes(' ') && fn !== 'global code' && fn !== 'module code' && fn !== 'eval code') {
      return undefined;
    }
    location = trimmed.slice(atSignIndex + 1).trim();
  }

  const cleanLoc = location.replace(/^\(|\)$/g, '');
  if (!cleanLoc) return undefined;
  if (cleanLoc === '<anonymous>' || cleanLoc === '[native code]' || cleanLoc === 'native') {
    return { fn, rawFile: cleanLoc };
  }
  const lineCol = /^(.*?):(\d+):(\d+)$/.exec(cleanLoc);
  if (lineCol) {
    return {
      fn,
      rawFile: lineCol[1]!,
      lineno: Number(lineCol[2]),
      colno: Number(lineCol[3]),
    };
  }
  const lineOnly = /^(.*?):(\d+)$/.exec(cleanLoc);
  return lineOnly ? { fn, rawFile: lineOnly[1]!, lineno: Number(lineOnly[2]) } : undefined;
}

export function parseSentryStackTrace(stack: string | undefined): readonly SentryStackFrame[] {
  if (!stack) return [];
  const frames: SentryStackFrame[] = [];
  for (const line of stack.split('\n')) {
    const raw = parseSingleStackLine(line);
    if (!raw) continue;
    const sanitized = sanitizeFrameFile(raw.rawFile);
    const fnMatch = /([A-Za-z_$][\w$.]{0,63})$/.exec(raw.fn.replace(/^async\s+/, '').trim());
    frames.push({
      filename: sanitized.filename,
      ...(sanitized.absPath ? { abs_path: sanitized.absPath } : {}),
      function: fnMatch?.[1] ? sanitizeChain(fnMatch[1]) : '<anonymous>',
      ...(raw.lineno !== undefined ? { lineno: raw.lineno } : {}),
      ...(raw.colno !== undefined ? { colno: raw.colno } : {}),
      in_app: sanitized.inApp,
    });
    if (frames.length >= MAX_STACK_FRAMES) break;
  }
  // Sentry 要求 frames 从最早调用方到最内层抛错点升序排列，与浏览器 error.stack 顺序相反。
  frames.reverse();
  return frames;
}

function shouldIgnoreError(type: string, rawMessage: string, frameCount: number): boolean {
  if (type === 'AbortError' || isFetchNetworkTypeError(type, rawMessage)) return true;
  if (
    /ResizeObserver loop (?:completed with undelivered notifications|limit exceeded)/i.test(
      rawMessage,
    )
  ) {
    return true;
  }
  return (rawMessage === 'Script error.' || rawMessage === 'Script error') && frameCount === 0;
}

function generateEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replaceAll('-', '');
  }
  let out = '';
  for (let i = 0; i < 32; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

function reportError(cause: unknown, source: FrontendErrorSource, componentStack?: string): void {
  try {
    if (!import.meta.env.PROD || !activeContext) return;
    if (!isAnalyticsEnabled() || navigator.doNotTrack === '1') return;
    if (reportedFingerprints.size >= MAX_REPORTED_FINGERPRINTS) return;

    const rawType =
      cause instanceof Error
        ? cause.name || 'Error'
        : source === 'unhandled_rejection'
          ? 'UnhandledRejection'
          : 'Error';
    const rawMessage = formatErrorText(cause);
    const rawStack =
      cause instanceof Error
        ? cause.stack
        : typeof cause === 'object' && cause !== null && 'stack' in cause
          ? typeof (cause as { readonly stack?: unknown }).stack === 'string'
            ? (cause as { readonly stack: string }).stack
            : undefined
          : undefined;

    const frames = parseSentryStackTrace(rawStack);
    if (shouldIgnoreError(rawType, rawMessage, frames.length)) return;

    const safeType = STANDARD_ERROR_TYPE.test(rawType.trim()) ? rawType.trim() : 'Error';
    const safeValue = extractSafeErrorSummary(rawMessage, source);
    const topFrame = frames.length > 0 ? frames[frames.length - 1] : undefined;
    const fingerprint = `${safeType}:${safeValue}:${topFrame?.filename ?? ''}:${topFrame?.lineno ?? 0}:${topFrame?.colno ?? 0}`;
    if (reportedFingerprints.has(fingerprint)) return;
    reportedFingerprints.add(fingerprint);

    const eventId = generateEventId();
    const safeRoute = anonymizeErrorRoute(activeContext.routes, window.location.pathname || '/');
    const cleanComponentStack = componentStack ? sanitizeComponentStack(componentStack) : '';

    const payloadJson = JSON.stringify({
      event_id: eventId,
      timestamp: Date.now() / 1000,
      platform: 'javascript',
      level: source === 'startup' ? 'fatal' : 'error',
      ...(activeContext.version ? { release: activeContext.version } : {}),
      dist: activeContext.platform,
      environment: 'production',
      tags: {
        platform: activeContext.platform,
        source,
        route: safeRoute,
      },
      request: {
        url: `app://hamsterbase${safeRoute}`,
        headers: { 'User-Agent': navigator.userAgent },
      },
      ...(cleanComponentStack
        ? { contexts: { react: { component_stack: cleanComponentStack } } }
        : {}),
      exception: {
        values: [
          {
            type: safeType,
            value: safeValue,
            ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
            mechanism: {
              type: source,
              handled: source === 'react_caught' || source === 'caught_runtime',
            },
          },
        ],
      },
    });

    const payloadBytes = new TextEncoder().encode(payloadJson).byteLength;
    const envelope =
      `${JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString(), dsn: SENTRY_DSN })}\n` +
      `${JSON.stringify({ type: 'event', content_type: 'application/json', length: payloadBytes })}\n` +
      `${payloadJson}\n`;

    // text/plain 属于 CORS 简单请求头，避免自定义协议 WebView 触发额外预检。
    void fetch(SENTRY_ENVELOPE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: payloadBytes < KEEPALIVE_MAX_BYTES,
      body: envelope,
    }).catch(() => undefined);
  } catch {
    // 隔离诊断异常。
  }
}

function ensureListenersInstalled(): void {
  if (listenersInstalled) return;
  listenersInstalled = true;

  setFrontendErrorHandler(reportError);
  setCaughtRuntimeErrorObserver((runtimeError) => reportError(runtimeError, 'caught_runtime'));

  window.addEventListener('error', (event: ErrorEvent) => {
    const cause =
      event.error ??
      (event.message
        ? {
            message: event.message,
            stack:
              event.filename && (event.lineno || event.colno)
                ? `Error: ${event.message}\n    at ${event.filename}:${event.lineno ?? 0}:${event.colno ?? 0}`
                : undefined,
          }
        : undefined);
    if (cause !== undefined) reportError(cause, 'window_error');
  });

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    reportError(event.reason, 'unhandled_rejection');
  });
}

export function activateBrowserErrorReporter(options: {
  readonly platform: AnalyticsPlatform;
  readonly routes: CompiledRoutes;
  readonly version?: string;
}): void {
  if (!import.meta.env.PROD) return;
  activeContext = {
    platform: options.platform,
    version: options.version?.trim() || undefined,
    routes: options.routes,
  };
  ensureListenersInstalled();
}

const STARTUP_FALLBACK_ROUTES = compileRouteTemplates([
  '/desktop/webpages/library/:webpageId?',
  '/mobile/read/:webpageId',
  '/mobile/collection/:collectionId',
]);

export function reportStartupFailure(
  cause: unknown,
  platform: AnalyticsPlatform | undefined,
  version?: string,
): void {
  if (!import.meta.env.PROD || !platform) return;
  if (platform === 'ios') setAnalyticsDefault(false);
  if ((platform === 'web' || platform === 'mobile-web') && !isSupportedWebAnalyticsLocation()) {
    return;
  }
  if (!activeContext) {
    activateBrowserErrorReporter({
      platform,
      routes: STARTUP_FALLBACK_ROUTES,
      version,
    });
  }
  reportError(cause, 'startup');
}
