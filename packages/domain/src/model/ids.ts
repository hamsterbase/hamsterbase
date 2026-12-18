import { defaultTranslate, type DomainTranslatePort } from '../ports';
import { DomainError } from './errors';

declare const libraryIdBrand: unique symbol;
declare const webpageIdBrand: unique symbol;
declare const ebookIdBrand: unique symbol;

export type LibraryId = string & { readonly [libraryIdBrand]: true };
export type WebpageId = string & { readonly [webpageIdBrand]: true };
export type EbookId = string & { readonly [ebookIdBrand]: true };

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const STABLE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;

export function libraryId(
  value: string,
  translate: DomainTranslatePort = defaultTranslate,
): LibraryId {
  if (!STABLE_ID_PATTERN.test(value)) {
    throw new DomainError('error.invalidIdentifier', { label: 'Library ID', value }, translate);
  }
  return value as LibraryId;
}

export function webpageId(
  value: string,
  translate: DomainTranslatePort = defaultTranslate,
): WebpageId {
  if (!UUID_V4_PATTERN.test(value)) {
    throw new DomainError('error.invalidWebpageId', { value }, translate);
  }
  return value as WebpageId;
}

export function ebookId(value: string, translate: DomainTranslatePort = defaultTranslate): EbookId {
  if (!UUID_V4_PATTERN.test(value)) {
    throw new DomainError('error.invalidEbookId', { value }, translate);
  }
  return value as EbookId;
}
