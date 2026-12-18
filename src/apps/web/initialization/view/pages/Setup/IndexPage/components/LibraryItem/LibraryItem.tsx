import { SettingsGroup } from '@hamsterbase-modules/ui';
import type { ReactNode } from 'react';
import { libraryManagementStyles } from '@/initialization/view/shared/styles/libraryManagementStyles';

export interface LibraryItemProps {
  readonly desc: string;
  readonly disabled?: boolean;
  readonly icon: ReactNode;
  readonly id: string;
  readonly onClick: () => void;
  readonly testId?: string;
  readonly title: string;
}

/** 资料库与演示模式共用的列表项，直接使用 SettingsGroup 卡片。 */
export function LibraryItem({
  desc,
  disabled = false,
  icon,
  id,
  onClick,
  testId,
  title,
}: LibraryItemProps) {
  return (
    <SettingsGroup
      data-testid={testId}
      layout="separated"
      role="listitem"
      items={[
        {
          id,
          type: 'label',
          title,
          description: (
            <span className={libraryManagementStyles.ItemEllipsis} title={desc}>
              {desc}
            </span>
          ),
          icon,
          value: null,
          chevron: true,
          disabled,
          variant: 'strong',
          onClick,
        },
      ]}
    />
  );
}
