// 读取 CSS 变量：几何量与时长只在样式 token 中定义，组件运行时按需读取。

/** CSS 变量的计算值（去除首尾空白）。 */
export function cssValue(element: Element, name: string) {
  return getComputedStyle(element).getPropertyValue(name).trim();
}

/** 以 px 表示的 CSS 变量的数值。 */
export function cssPx(element: Element, name: string) {
  return parseFloat(cssValue(element, name));
}

/** CSS 变量里的时长（ms 或 s），返回毫秒；读不到时为 0。 */
export function cssMs(element: Element, name: string) {
  const value = cssValue(element, name);
  return (value.endsWith('ms') ? parseFloat(value) : parseFloat(value) * 1000) || 0;
}
