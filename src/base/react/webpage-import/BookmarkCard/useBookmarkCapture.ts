import { useState } from 'react';
import { errorMessage } from '@/base/utils/error';

/** 书签阅读页的原生快照捕获状态：防重复点击，失败时保留错误信息供页面展示。 */
export function useBookmarkCapture(onCapture: (() => Promise<void>) | undefined) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    if (busy || !onCapture) return;
    setBusy(true);
    setError('');
    try {
      await onCapture();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  return { available: !!onCapture, busy, error, run };
}
