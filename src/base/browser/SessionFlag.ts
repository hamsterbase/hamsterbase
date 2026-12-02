/** sessionStorage 中的开关；存储不可用时视为未设置，写入失败时忽略。 */
export class SessionFlag {
  constructor(private readonly key: string) {}

  get(): boolean {
    try {
      return window.sessionStorage.getItem(this.key) === '1';
    } catch {
      return false;
    }
  }

  set(): void {
    try {
      window.sessionStorage.setItem(this.key, '1');
    } catch {
      // 不可用时，刷新后回到持久配置决定的入口。
    }
  }

  clear(): void {
    try {
      window.sessionStorage.removeItem(this.key);
    } catch {
      // 不可用时无需处理，页面仍会继续刷新。
    }
  }
}
