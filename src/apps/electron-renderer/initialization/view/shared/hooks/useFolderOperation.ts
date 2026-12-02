import { useRef, useState } from 'react';
import { errorMessage } from '@/base/utils/error';

export type FolderOperation = ReturnType<typeof useFolderOperation>;

export function useFolderOperation(initialError?: string, onError?: (message: string) => void) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const run = async (operation: () => unknown | Promise<unknown>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await operation();
    } catch (cause) {
      const message = errorMessage(cause);
      if (onError) onError(message);
      else setError(message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}
