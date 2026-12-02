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
  const label = localize('reader.appearance');

  return (
    <MobileSheet open={open} title={label} onClose={onClose}>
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
      <div className="m-sheet-group">
        <button type="button" className="m-sheet-action is-cancel" onClick={onClose}>
          {localize('common.close')}
        </button>
      </div>
    </MobileSheet>
  );
}
