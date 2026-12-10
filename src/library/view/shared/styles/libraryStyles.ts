import { contentPanel } from '@/library/view/shared/styles/contentPanel';
import { cx } from '@/base/styles/cx';
import { motion } from '@/base/styles/motion';

export const libraryStyles = {
  Root: 'flex h-full min-h-0 overflow-hidden bg-surface py-2 [:root[data-macos-titlebar=true]_&]:pt-0 pr-2',
  Body: cx('flex min-h-0 min-w-0 flex-1 overflow-hidden', contentPanel),
  Panel: 'min-h-0 min-w-0 overflow-hidden bg-surface',
  ListPanel: cx(
    'relative min-h-0 min-w-0 flex-none bg-surface [&:has([data-dragging=true])]:duration-0',
    motion.panelTransition,
  ),
  ListClip: 'h-full overflow-hidden',
} as const;
