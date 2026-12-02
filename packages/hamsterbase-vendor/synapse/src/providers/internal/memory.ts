/** 内存 provider 的故障注入钩子。 */
export type MemoryFault = (
  operation: string,
  key?: string,
) => void | Promise<void>;

export interface MemoryOptions {
  readonly fault?: MemoryFault;
}

export function copyBytes(bytes: Uint8Array): Uint8Array {
  return bytes.slice();
}
