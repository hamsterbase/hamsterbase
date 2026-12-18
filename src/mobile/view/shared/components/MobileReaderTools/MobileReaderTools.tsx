import { BottomNav } from '@hamsterbase-modules/ui-mobile';
import { Pencil } from 'lucide-react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  IPreferencesService,
  type ReaderToolScene,
} from '@/platform/preferences/common/preferencesService';
import { arrangeReaderTools } from './readerToolLayout';
import './mobileReaderTools.css';

export interface MobileReaderTool {
  readonly id: string;
  readonly label: string;
  /** 配置面板中的固定名称，label 随状态变化时提供。 */
  readonly name?: string;
  readonly icon: ReactNode;
  readonly onSelect: () => void;
  readonly pressed?: boolean;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly opensDialog?: boolean;
  /** 只能放在更多中，不能设为常驻。 */
  readonly overflowOnly?: boolean;
  readonly testId?: string;
}

const classNames = {
  Root: 'm-reader-tools',
  Backdrop: 'm-reader-tools-backdrop',
  Surface: 'm-reader-tools-surface',
  Row: 'm-tab-row',
  Item: 'm-tab',
  Icon: 'm-tab-icon',
  OverflowButton: 'm-reader-tools-more',
  OverflowChevron: 'm-reader-tools-chevron',
};

/** 阅读页底部工具栏：常驻项由用户在本机配置，「更多」在同一胶囊内展开全部操作。 */
export function MobileReaderTools({
  label,
  scene,
  tools,
  hidden,
  concealed,
  testId,
  onOpenChange,
  onCustomize,
}: {
  readonly label: string;
  readonly scene: ReaderToolScene;
  readonly tools: readonly MobileReaderTool[];
  readonly hidden?: boolean;
  readonly concealed?: boolean;
  readonly testId?: string;
  readonly onOpenChange?: (open: boolean) => void;
  readonly onCustomize: () => void;
}) {
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeReaderTools);
  const { pinned, rest } = arrangeReaderTools(tools, preferences.readerTools(scene));
  const disabled = new Set(tools.filter((tool) => tool.disabled).map((tool) => tool.id));
  return (
    <BottomNav
      aria-label={label}
      hidden={hidden}
      className={concealed ? 'is-hidden' : undefined}
      style={{ '--m-reader-tools-columns': pinned.length + 1 } as CSSProperties}
      data-testid={testId}
      maxVisibleItems={pinned.length}
      overflowLabel={localize('mobile.moreActions')}
      overflowButtonProps={{ 'data-testid': testId && testId + '-more' }}
      classNames={classNames}
      onOpenChange={onOpenChange}
      // BottomNav 只提供链接项；阅读工具都是就地操作，渲染成按钮才有正确的语义和禁用态。
      renderLink={({ href: _href, ...props }) => (
        <button
          type="button"
          {...(props as ButtonHTMLAttributes<HTMLButtonElement>)}
          disabled={disabled.has(String(props['data-tool']))}
        />
      )}
      items={[
        ...[...pinned, ...rest].map((tool) => ({
          id: tool.id,
          href: '',
          label: tool.label,
          icon: tool.icon,
          className: tool.danger ? 'is-danger' : undefined,
          'data-tool': tool.id,
          'data-testid': tool.testId,
          'aria-pressed': tool.pressed,
          'aria-haspopup': tool.opensDialog ? ('dialog' as const) : undefined,
          onClick: tool.onSelect,
        })),
        {
          id: 'customize',
          href: '',
          label: localize('mobile.readerToolsCustomize'),
          icon: <Pencil size={17} strokeWidth={1.75} />,
          className: 'is-customize',
          'data-testid': testId && testId + '-customize',
          'aria-haspopup': 'dialog' as const,
          onClick: onCustomize,
        },
      ]}
    />
  );
}
