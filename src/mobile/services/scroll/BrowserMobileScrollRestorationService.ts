import { IMobileRouterService, type MobileRouterService } from '../router/mobileRouterService';
import type { MobileScrollRestorationService } from './mobileScrollRestorationService';

/** 最多记住的历史记录数；超出后丢弃最久未更新的位置。 */
const MAX_REMEMBERED_ENTRIES = 50;

/**
 * 移动端页面的滚动区域随路由卸载，浏览器不会自动恢复。按历史记录保存滚动位置，
 * 返回到同一条记录时恢复；进入新记录时从顶部开始。
 */
export class BrowserMobileScrollRestorationService implements MobileScrollRestorationService {
  declare readonly _serviceBrand: undefined;
  private readonly positions = new Map<string, number>();

  constructor(@IMobileRouterService private readonly routerService: MobileRouterService) {}

  readonly bindScrollContainer = (element: HTMLElement | null): (() => void) | undefined => {
    if (!element) return undefined;
    const pathname = this.routerService.location.pathname;
    let key: string | undefined = this.routerService.location.key;
    // 返回时列表数据已在内存中，与页面同一次提交渲染，可以直接恢复。
    const saved = this.positions.get(key);
    if (saved !== undefined) element.scrollTop = saved;

    const handleScroll = () => {
      if (key !== undefined) this.remember(key, element.scrollTop);
    };
    const locationListener = this.routerService.onDidChangeLocation(() => {
      if (key === undefined) return;
      const next = this.routerService.location;
      if (this.routerService.historyAction === 'REPLACE' && next.pathname === pathname) {
        // 页面改写自己的地址（例如把搜索词写入地址）会换新标识，位置随之迁移。
        this.positions.delete(key);
        key = next.key;
        this.remember(key, element.scrollTop);
        return;
      }
      // 页面即将离开，停止记录，避免卸载过程中的滚动事件写入其他历史记录。
      key = undefined;
    });
    element.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      element.removeEventListener('scroll', handleScroll);
      locationListener.dispose();
    };
  };

  getSavedScrollTop(): number {
    return this.positions.get(this.routerService.location.key) ?? 0;
  }

  private remember(key: string, top: number): void {
    this.positions.delete(key);
    this.positions.set(key, top);
    if (this.positions.size > MAX_REMEMBERED_ENTRIES) {
      const oldest = this.positions.keys().next().value;
      if (oldest !== undefined) this.positions.delete(oldest);
    }
  }
}
