import { Button, Form } from '@hamsterbase/ui';
import { Folder } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { fieldStyles } from '@/initialization/view/shared/styles/fieldStyles';
import { folderSetupStyles } from '../../../../shared/styles/folderSetupStyles';
import { createFolderStyles as styles } from '../../styles/createFolderStyles';

/** 第一步：资料库名称和空文件夹位置；文件夹只能通过系统对话框选择。 */
export function LocationFields({
  formId,
  busy,
  name,
  folder,
  note,
  onNameChange,
  onChooseFolder,
  onSubmit,
}: {
  readonly formId: string;
  readonly busy: boolean;
  readonly name: string;
  readonly folder: string;
  readonly note?: string;
  readonly onNameChange: (name: string) => void;
  readonly onChooseFolder: () => void;
  readonly onSubmit: () => void;
}) {
  return (
    <div className={folderSetupStyles.Form}>
      <Form
        id={formId}
        items={[
          {
            id: 'name',
            type: 'input',
            label: localize('onboarding.libraryName'),
            value: name,
            required: true,
            disabled: busy,
            className: fieldStyles.Input,
            placeholder: localize('onboarding.namePlaceholder'),
            onChange: onNameChange,
          },
        ]}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      />
      <div className={folderSetupStyles.Field}>
        <span className={folderSetupStyles.Label}>{localize('folder.position')}</span>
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
        <p className={folderSetupStyles.Hint}>{localize('folder.locationHint')}</p>
      </div>
      {note ? <p className={styles.Note}>{note}</p> : null}
    </div>
  );
}
