import { z } from 'zod';

import type { AssetRef } from '../assets.js';
import type { ItemSummary, NamespaceSyncScope } from '../namespace.js';
import type { ItemId } from '../shared.js';

export const itemIdSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
export const contentHashSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const namespaceNameSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);

const finiteNumberSchema = z.number().refine(Number.isFinite);
const summaryValueSchema = z.union([
  z.null(),
  z.string(),
  finiteNumberSchema,
  z.array(z.string()),
  z.array(finiteNumberSchema),
]);

export const itemSummarySchema = z.record(z.string(), summaryValueSchema);

const progressCallbackSchema = z.custom<(...args: never[]) => unknown>(
  (value) => typeof value === 'function',
);

export const namespaceSyncScopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('global') }).strict(),
  z.object({ kind: z.literal('item'), id: itemIdSchema }).strict(),
  z
    .object({
      kind: z.literal('full'),
      ifEmpty: z.boolean().optional(),
      onProgressChange: progressCallbackSchema.optional(),
    })
    .strict(),
]);

const positiveSafeIntegerSchema = z
  .number()
  .refine((value) => Number.isSafeInteger(value) && value > 0, 'invalid positive byteLength');

// 保留未来版本的扩展字段，避免读取或回写时拒绝、丢失这些字段；编码仍须受当前解码器支持。
export const assetChunkRefSchema = z
  .object({
    id: contentHashSchema,
    byteLength: positiveSafeIntegerSchema,
    encoding: z.enum(['identity', 'gzip']),
  })
  .passthrough();

export const assetRefSchema = z
  .object({
    id: contentHashSchema,
    byteLength: positiveSafeIntegerSchema,
    mediaType: z.string().optional(),
    fileName: z.string().optional(),
    chunks: z.array(assetChunkRefSchema).min(1, 'asset ref has no chunks'),
  })
  .passthrough()
  .superRefine((ref, context) => {
    const total = ref.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    if (total !== ref.byteLength) {
      context.addIssue({
        code: 'custom',
        message: `asset byteLength mismatch: chunks sum to ${total}, ref says ${ref.byteLength}`,
        path: ['byteLength'],
      });
    }
  });

const nonNegativeSafeIntegerSchema = z
  .number()
  .refine((value) => Number.isSafeInteger(value) && value >= 0);

export const itemSyncAckSchema = z.tuple([nonNegativeSafeIntegerSchema, contentHashSchema]);

export function assertItemId(value: unknown): asserts value is ItemId {
  if (!itemIdSchema.safeParse(value).success) {
    throw new Error(`invalid itemId: ${String(value)}`);
  }
}

export function assertNamespaceName(value: unknown): asserts value is string {
  if (!namespaceNameSchema.safeParse(value).success) {
    throw new Error(`invalid namespace name: ${String(value)}`);
  }
}

export function assertItemSummary(value: unknown): asserts value is ItemSummary {
  parseItemSummary(value);
}

/** 校验并复制 summary，隔离调用方在异步保存期间的后续修改。 */
export function parseItemSummary(value: unknown): ItemSummary {
  const result = itemSummarySchema.safeParse(value);
  if (result.success) {
    return result.data as ItemSummary;
  }
  const key = result.error.issues[0]?.path[0];
  throw new Error(
    typeof key === 'string' ? `invalid item summary value: ${key}` : 'invalid item summary',
  );
}

export function parseNamespaceSyncScope(value: unknown): NamespaceSyncScope {
  const result = namespaceSyncScopeSchema.safeParse(value);
  if (!result.success) {
    const candidate = value as { readonly kind?: unknown; readonly id?: unknown };
    if (candidate?.kind === 'item' && result.error.issues.some((issue) => issue.path[0] === 'id')) {
      assertItemId(candidate.id);
    }
    throw new Error('invalid namespace sync scope');
  }
  return result.data as NamespaceSyncScope;
}

export function parseAssetRef(value: unknown): AssetRef {
  const result = assetRefSchema.safeParse(value);
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? 'invalid asset ref');
  }
  return result.data as AssetRef;
}
