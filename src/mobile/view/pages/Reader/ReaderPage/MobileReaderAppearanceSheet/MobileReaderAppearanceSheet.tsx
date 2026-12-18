import { localize } from '@/base/locales/nls';
import { ReaderAppearanceControls } from '@/base/react/ReaderAppearanceControls/ReaderAppearanceControls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { MobileSegmented } from '@/mobile/view/shared/components/MobileSegmented/MobileSegmented';
import { MobileSheet } from '@/mobile/view/shared/components/MobileSheet/MobileSheet';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import './mobileReaderAppearanceSheet.css';

export function MobileReaderAppearanceSheet({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeReaderAppearance);
  return (
    <MobileSheet open={open} label={localize('reader.appearance')} onClose={onClose}>
      <ReaderAppearanceControls
        device="mobile"
        value={preferences.readerAppearance}
        onChange={(change) => preferences.updateReaderAppearance(change)}
        renderChoices={(control) => (
          <div className="m-reader-appearance-track">
            <MobileSegmented {...control} />
          </div>
        )}
      />
    </MobileSheet>
  );
}
