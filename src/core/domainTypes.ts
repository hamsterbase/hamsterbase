import { localize } from '@/base/locales/nls';

declare const libraryIdBrand: unique symbol;
declare const webpageIdBrand: unique symbol;

export type LibraryId = string & { readonly [libraryIdBrand]: true };
export type WebpageId = string & { readonly [webpageIdBrand]: true };

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const STABLE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;

export function libraryId(value: string): LibraryId {
  return assertStableId(value, 'Library ID') as LibraryId;
}

export function webpageId(value: string): WebpageId {
  if (!UUID_V4_PATTERN.test(value)) {
    throw new Error(localize('error.invalidWebpageId', { value }));
  }
  return value as WebpageId;
}

function assertStableId(value: string, label: string): string {
  if (!STABLE_ID_PATTERN.test(value)) {
    throw new Error(localize('error.invalidIdentifier', { label, value }));
  }
  return value;
}
