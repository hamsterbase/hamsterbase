import { useBlocker } from 'react-router';
import { handleMobileDialogBack } from '@/mobile/services/routes/mobileDialogBack';

export function useEbookBack(dismiss?: () => boolean) {
  useBlocker(({ historyAction }) => {
    if (historyAction !== 'POP') return false;
    return handleMobileDialogBack() || !!dismiss?.();
  });
}
