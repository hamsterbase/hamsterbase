import { Form } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { fieldStyles } from '@/initialization/view/shared/styles/fieldStyles';
import { FolderField } from '../../../../shared/components/FolderField/FolderField';
import { folderSetupStyles } from '../../../../shared/styles/folderSetupStyles';

/** 资料库名称与空文件夹位置；文件夹只能通过系统对话框选择。 */
export function LocationFields({
  formId,
  busy,
  name,
  folder,
  folderError,
  note,
  onNameChange,
  onChooseFolder,
  onSubmit,
}: {
  readonly formId: string;
  readonly busy: boolean;
  readonly name: string;
  readonly folder: string;
  readonly folderError?: string;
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
      <FolderField
        busy={busy}
        error={folderError}
        folder={folder}
        note={note}
        onChooseFolder={onChooseFolder}
      />
    </div>
  );
}
