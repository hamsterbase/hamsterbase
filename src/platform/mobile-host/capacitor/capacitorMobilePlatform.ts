/** Capacitor 在页面入口执行前注入平台标识，手机浏览器仍使用 Web 入口。 */
export function capacitorMobilePlatform() {
  const bridge = (
    window as Window & { Capacitor?: { isNativePlatform?(): boolean; getPlatform?(): string } }
  ).Capacitor;
  const platform = bridge?.isNativePlatform?.() && bridge.getPlatform?.();
  return platform === 'android' || platform === 'ios' ? platform : undefined;
}
