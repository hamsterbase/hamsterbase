import { createDecorator } from '@hamsterbase/foundation/instantiation';

export interface MobileScrollRestorationService {
  readonly _serviceBrand: undefined;
  /**
   * 作为页面滚动容器的 ref 回调：按当前历史记录恢复保存的滚动位置，并在滚动时记录。
   * 返回的函数解除绑定；引用保持不变，可直接传给 `ref`。
   */
  readonly bindScrollContainer: (element: HTMLElement | null) => (() => void) | undefined;
  /** 读取当前历史记录保存的滚动位置；无记录时返回 0。 */
  getSavedScrollTop(): number;
}

export const IMobileScrollRestorationService = createDecorator<MobileScrollRestorationService>(
  'hamsterbase.mobile.scrollRestorationService',
);
