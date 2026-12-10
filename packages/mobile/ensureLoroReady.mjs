import { ensureLoroInitialized } from './loro.mjs';

export async function ensureLoroReady() {
  await ensureLoroInitialized();
}
