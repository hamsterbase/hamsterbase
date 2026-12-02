/** ArkWeb 在包内页面执行入口模块前注入此对象。 */
export interface HarmonyBridge {
  invoke(method: string, options: string): Promise<string>;
}

export function getHarmonyBridge(): HarmonyBridge | undefined {
  if (window.top !== window || location.origin !== 'https://hamsterbase.localhost:8443') return;
  const bridge = (window as Window & { HamsterBaseHarmony?: HarmonyBridge }).HamsterBaseHarmony;
  return typeof bridge?.invoke === 'function' ? bridge : undefined;
}
