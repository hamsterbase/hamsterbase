const objectHasOwnProperty = Object.prototype.hasOwnProperty;

// Android 旧版系统 WebView（Chromium < 93）缺少 Object.hasOwn。
export function hasOwn(target: object, key: PropertyKey): boolean {
  return objectHasOwnProperty.call(target, key);
}
