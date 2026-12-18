import { Button } from '@hamsterbase-modules/ui';
import { Folder } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import { folderSetupStyles as styles } from '../../styles/folderSetupStyles';

export function FolderField({
  busy,
  className,
  error,
  folder,
  note,
  onChooseFolder,
}: {
  readonly busy: boolean;
  readonly className?: string;
  readonly error?: string;
  readonly folder: string;
  readonly note?: string;
  readonly onChooseFolder: () => void;
}) {
  return (
    <div className={cx(styles.Field, className)}>
      <span className={styles.Label}>{localize('folder.position')}</span>
      <div className={styles.LocationRow}>
        <span className={styles.LocationValue} title={folder || undefined}>
          <Folder aria-hidden className={styles.LocationIcon} size={14} strokeWidth={1.7} />
          {folder ? (
            <span className={styles.LocationText}>{folder}</span>
          ) : (
            <span className={styles.LocationPlaceholder}>
              {localize('folder.emptyFolderPlaceholder')}
            </span>
          )}
        </span>
        <Button
          disabled={busy}
          size="lg"
          type="button"
          variant="secondary"
          onClick={onChooseFolder}
        >
          {localize(folder ? 'folder.change' : 'folder.choose')}
        </Button>
      </div>
      {error ? (
        <p className={styles.FieldError} role="alert">
          {error}
        </p>
      ) : null}
      {note ? <p className={styles.Note}>{note}</p> : null}
    </div>
  );
}
