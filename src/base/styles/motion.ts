// 侧栏与联动面板统一使用 300ms cubic-bezier(0.22, 1, 0.36, 1)，减少动态效果时停用。
export const motion = {
  panelTransition:
    'transition-[width,border-width,visibility] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
  // 侧栏收起后补出的内容边距，与侧栏宽度同步过渡。
  insetTransition:
    'transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
  // 只在侧栏从隐藏重新出现时播放（由 data-entering 标记），首次打开页面不播放。
  sidebarEnter:
    'data-[entering=true]:[animation:hb-sidebar-in_300ms_cubic-bezier(0.22,1,0.36,1)] motion-reduce:!animate-none',
  // 切换模式时从 iframe 插入开始淡入，避免等待图片加载后才显示正文。
  documentFadeIn:
    'motion-safe:starting:opacity-0 motion-safe:transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
} as const;
