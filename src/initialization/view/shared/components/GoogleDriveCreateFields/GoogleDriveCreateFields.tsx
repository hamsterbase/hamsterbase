import { Form, type FormItem } from '@hamsterbase/ui';
import { useState } from 'react';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { googleDriveCreateFormSchema } from '@/core/googleDriveFormSchema';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { fieldStyles } from '@/initialization/view/shared/styles/fieldStyles';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';

export interface GoogleDriveCreateSubmission {
  readonly name: string;
}

/** 网页端 Google Drive 新建资料库表单（仅需输入本地显示名称，系统自动生成根文件夹标识）。 */
export function GoogleDriveCreateFields({
  formId,
  busy,
  onSubmit,
}: {
  readonly formId: string;
  readonly busy: boolean;
  readonly onSubmit: (submission: GoogleDriveCreateSubmission) => Promise<void> | void;
}) {
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string>();

  const items: FormItem[] = [
    {
      id: 'name',
      type: 'input',
      label: localize('onboarding.libraryName'),
      value: name,
      error: nameError,
      className: fieldStyles.Input,
      disabled: busy,
      required: true,
      placeholder: localize('onboarding.namePlaceholder'),
      'data-testid': desktopInitializationTestIds.googleDriveName,
      onChange: (next: string) => {
        setName(next);
        if (nameError) setNameError(undefined);
      },
    },
  ];

  return (
    <div className={onboardingStyles.Form}>
      <Form
        id={formId}
        className={onboardingStyles.S3Form}
        aria-label={localize('onboarding.credentialsStep')}
        items={items}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          const parsed = googleDriveCreateFormSchema.safeParse({ name });
          if (!parsed.success) {
            setNameError(z.flattenError(parsed.error).fieldErrors.name?.[0]);
            return;
          }
          setNameError(undefined);
          void onSubmit(parsed.data);
        }}
      />
    </div>
  );
}
