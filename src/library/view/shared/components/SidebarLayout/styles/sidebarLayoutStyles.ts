import { cx } from '@/base/styles/cx';
import { motion } from '@/base/styles/motion';

export const sidebarLayoutStyles = {
  // 侧栏收起后左侧补齐与右侧一致的 8px 边距。
  Root: cx(
    'flex h-full min-h-0 min-w-0 flex-1 data-[sidebar-hidden=true]:pl-2',
    motion.insetTransition,
  ),
  // 收起时延后隐藏，拖动期间不插值。
  Sidebar: cx(
    'relative min-h-0 shrink-0 bg-surface data-[collapsed=true]:[transition-delay:0s,0s,300ms] [&:has([data-dragging=true])]:transition-none motion-reduce:!delay-0',
    motion.panelTransition,
  ),
  Clip: 'h-full overflow-hidden',
  Inner: cx('h-full min-h-0', motion.sidebarEnter),
  Content: 'flex min-h-0 min-w-0 flex-1 flex-col outline-none',
} as const;
