export type DomainMessageVariables = Readonly<Record<string, string | number>>;

export type DomainMessageKey = keyof typeof DEFAULT_DOMAIN_MESSAGES;

export type DomainTranslatePort = (
  key: DomainMessageKey,
  variables?: DomainMessageVariables,
) => string;

export interface DomainProgressCachePort {
  read(libraryScope: string, itemId: string): string | null | undefined;
  write(libraryScope: string, itemId: string, value: string): void;
  remove(libraryScope: string, itemId: string): void;
}

export type VerifyRecoveryPort = (signal: AbortSignal) => Promise<void>;

export interface DomainPorts {
  readonly generateId?: () => string;
  readonly now?: () => number;
  readonly progressCache?: DomainProgressCachePort;
  readonly verifyRecovery?: VerifyRecoveryPort;
  readonly translate?: DomainTranslatePort;
  readonly clientId?: string;
  readonly progressSaveDelayMs?: number;
  readonly progressCacheDelayMs?: number;
  readonly onUnexpectedError?: (error: unknown) => void;
}

export interface DomainClock {
  readonly generateId: () => string;
  readonly now: () => number;
  readonly translate: DomainTranslatePort;
}

export const DEFAULT_DOMAIN_MESSAGES = Object.freeze({
  'error.invalidIdentifier': 'Invalid {{label}}: {{value}}',
  'error.invalidWebpageId': 'Invalid webpage ID: {{value}}',
  'error.invalidEbookId': 'Invalid ebook ID: {{value}}',
  'error.unsupportedSnapshotFile': 'Unsupported snapshot file: {{fileName}}',
  'error.annotationNotFound': 'Webpage annotation not found: {{annotationId}}',
  'error.webpageNotDownloaded': 'Not downloaded yet. Go online and try again.',
  'error.webpageContentMissing': 'Webpage content not found: {{webpageId}}',
  'error.unknownDocumentOperation': 'Unknown library operation.',
  'error.synapseLibraryNotOpen': 'Library is not open.',
  'error.upgradeRequired': 'This library uses a newer format. Update HamsterBase to sync.',
  'error.unknown': 'Unknown error: {{reason}}',
  'import.invalidUrl': 'Enter a valid webpage URL.',
  'import.alreadySnapshot': 'This link already has an offline snapshot.',
  'import.noSnapshot': 'This bookmark has no snapshot to export.',
  'hamsterbaseImport.contentMismatch': 'Snapshot integrity check failed (size or hash mismatch).',
  'account.limitReached':
    'Library limit reached ({{limit}} webpages). Sign in or buy lifetime access to keep saving.',
  'library.syncError': 'Sync error',
  'library.summaryUnavailable':
    'Couldn’t update summaries for {{count}} webpages. Original data was kept.',
  'ebook.loadFailed': "Couldn't load ebooks",
  'ebook.error.notDownloaded': "This book isn't on this device yet. Connect and try again.",
  'ebook.error.missing': 'This ebook could not be found.',
  'ebook.error.corrupted': 'The ebook is damaged or incomplete.',
  'ebook.error.unsupported': 'Unsupported file. Choose an EPUB, MOBI, AZW3, PDF or TXT file.',
  'ebook.error.unsupportedVersion':
    "This ebook isn't supported in this version. Please update the app.",
  'ebook.error.invalidAnnotationRange':
    'The annotation location is invalid. Select the text again.',
  'ebook.error.uploadUnavailable':
    "The ebook couldn't be uploaded. Check your connection and try again.",
  'view.missing': 'View not found',
  'view.upgrade': 'Created with a newer version of HamsterBase. Update to open or edit.',
  'translation.unsupportedConfig': 'Unsupported translation configuration.',
  'translation.missingFields': 'Enter a base URL, model ID, and API key.',
  'translation.invalidEndpoint': 'Enter a valid HTTP(S) base URL.',
  'mobile.pendingEdits': 'Unsynced edits remain. Go online and finish syncing before deleting.',
  'rule.empty': 'Enter a boolean expression.',
  'rule.tooComplex': 'Shorten the expression or reduce its nesting.',
  'rule.string': 'Close the quoted string.',
  'rule.escape': 'Unsupported escape character {{value}}.',
  'rule.strict': 'Use the strict comparison operator {{value}}.',
  'rule.unsupported': 'Unsupported syntax {{value}}.',
  'rule.boolean': 'A boolean condition is required here.',
  'rule.expected': 'Expected {{value}} here.',
  'rule.unexpected': 'Unexpected token {{value}}.',
  'rule.numeric': 'Requires numbers. Use numbers or constants on the right.',
  'rule.expression': 'Expected an expression here.',
  'rule.identifier': 'Unknown identifier {{value}}.',
  'rule.field': 'Unknown webpage field {{value}}.',
  'rule.member': 'Unsupported property {{value}}.',
  'rule.method': 'This type does not support the method {{value}}.',
  'rule.noArgs': 'This method takes no arguments.',
  'rule.stringArg': 'Requires one quoted string argument.',
  'rule.enum': 'Use html, mhtml, webarchive, or url as the file type.',
  'rule.type': 'Use matching types. For lists, compare length or use includes.',
  'rule.literal': 'Use a literal or numeric constant expression on the right.',
});

export function defaultTranslate(
  key: DomainMessageKey,
  variables?: DomainMessageVariables,
): string {
  const template: string = DEFAULT_DOMAIN_MESSAGES[key];
  if (!variables) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (placeholder, name: string) => {
    const value = variables[name];
    return value === undefined ? placeholder : String(value);
  });
}

export function defaultGenerateId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function defaultNow(): number {
  return Date.now();
}

export function resolveDomainClock(ports?: DomainPorts): DomainClock {
  return {
    generateId: ports?.generateId ?? defaultGenerateId,
    now: ports?.now ?? defaultNow,
    translate: ports?.translate ?? defaultTranslate,
  };
}
