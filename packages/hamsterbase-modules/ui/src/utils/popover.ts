let nativePopoverSupported: boolean | undefined;
let modalPseudoSupported: boolean | undefined;

/** 检测当前浏览器是否原生支持 HTML Popover API（Chrome 114+）。 */
export function supportsNativePopover(): boolean {
  if (nativePopoverSupported === undefined) {
    nativePopoverSupported =
      typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
  }
  return nativePopoverSupported;
}

export function isPopoverOpen(element: HTMLElement | null | undefined): boolean {
  if (!element) return false;
  if (supportsNativePopover()) return element.matches(':popover-open');
  return element.hasAttribute('data-popover-open');
}

export function showPopoverSafe(element: HTMLElement): void {
  if (supportsNativePopover()) {
    if (!element.matches(':popover-open')) element.showPopover();
  } else {
    element.setAttribute('data-popover-open', '');
    element.hidden = false;
  }
}

export function hidePopoverSafe(element: HTMLElement | null | undefined): void {
  if (!element) return;
  if (supportsNativePopover()) {
    if (element.matches(':popover-open')) element.hidePopover();
  } else {
    element.removeAttribute('data-popover-open');
    element.hidden = true;
  }
}

/** 安全判断元素是否位于顶层（避免在 Chrome 87 中调用不支持的 :popover-open / :modal 伪类抛错）。 */
export function isTopLayerElement(element: Element): boolean {
  if (supportsNativePopover() && element.matches(':popover-open')) return true;
  if (modalPseudoSupported === undefined) {
    try {
      element.matches(':modal');
      modalPseudoSupported = true;
    } catch {
      modalPseudoSupported = false;
    }
  }
  if (modalPseudoSupported && element.matches(':modal')) return true;
  try {
    return element.matches(':fullscreen');
  } catch {
    return false;
  }
}
