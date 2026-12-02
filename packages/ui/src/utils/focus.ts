// 统一的键盘焦点样式：1px 实线描边，偏移量由控件表面决定。
// Tailwind 只识别完整写出的类名，所以直接聚焦和通过 peer 聚焦各写一份。

/** 元素自身获得键盘焦点时。 */
export const focusRing =
  'focus-visible:outline-1 focus-visible:outline-solid focus-visible:outline-hub-focus-ring';

/** 前一个兄弟节点（peer，如隐藏的原生 input）获得键盘焦点时。 */
export const peerFocusRing =
  'peer-focus-visible:outline-1 peer-focus-visible:outline-solid peer-focus-visible:outline-offset-2 peer-focus-visible:outline-hub-focus-ring';
