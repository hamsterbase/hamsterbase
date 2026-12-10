import { localize } from '@/base/locales/nls';
import { randomUuid } from '@/base/utils/randomUuid';
import type { GoogleDriveRemoteLibrarySummary } from './googleDrive';
import { z } from 'zod';

export const GOOGLE_DRIVE_ROOT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isValidGoogleDriveRootId(value: string): boolean {
  return GOOGLE_DRIVE_ROOT_ID_PATTERN.test(value);
}

export function generateGoogleDriveRootId(): string {
  return randomUuid();
}

export function shortGoogleDriveRootId(rootId: string): string {
  return rootId.length > 8 ? rootId.slice(0, 8) : rootId;
}

export function formatGoogleDriveRestoreSubtitle(
  item: Pick<GoogleDriveRemoteLibrarySummary, 'rootId' | 'createdAt' | 'alreadyRegistered'>,
  locale: string,
  alreadyAddedLabel: string,
): string {
  const parts: string[] = [];
  if (Number.isFinite(item.createdAt) && item.createdAt > 0) {
    try {
      parts.push(
        new Intl.DateTimeFormat(locale, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        }).format(new Date(item.createdAt)),
      );
    } catch {
      // 非预期 locale 忽略日期格式化，保留短 ID 展示。
    }
  }
  parts.push(`ID ${shortGoogleDriveRootId(item.rootId)}`);
  if (item.alreadyRegistered) {
    parts.push(alreadyAddedLabel);
  }
  return parts.join(' · ');
}

export const googleDriveCreateFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, {
      error: () =>
        localize('onboarding.s3FieldRequired', { field: localize('onboarding.libraryName') }),
    }),
});

export const googleDriveRestoreFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, {
      error: () =>
        localize('onboarding.s3FieldRequired', { field: localize('googleDrive.localNameLabel') }),
    }),
  rootId: z
    .string()
    .trim()
    .min(1, {
      error: () => localize('googleDrive.selectRequired'),
    })
    .refine(isValidGoogleDriveRootId, {
      error: () => localize('googleDrive.invalidRootId'),
    }),
});
