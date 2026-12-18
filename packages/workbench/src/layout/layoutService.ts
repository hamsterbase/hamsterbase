import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

/** 一个区域的开合与尺寸；尺寸为空时由组件使用默认值。 */
export interface PartState {
  readonly visible: boolean;
  readonly size?: number;
}

export interface PartChange {
  readonly id: string;
  readonly visibilityChanged: boolean;
}

/** 保存各区域的显示、隐藏与尺寸（参考 VS Code 的 IWorkbenchLayoutService）。 */
export interface LayoutService {
  readonly onDidChangePart: Event<PartChange>;
  readonly _serviceBrand: undefined;
  /** 声明区域及其默认状态；重复声明时保留当前状态。 */
  registerPart(id: string, initial: PartState): void;
  getPart(id: string): PartState;
  setVisible(id: string, visible: boolean): void;
  setSize(id: string, size: number): void;
  /** 恢复为声明时的默认状态。 */
  reset(ids: readonly string[]): void;
}

export const ILayoutService = createDecorator<LayoutService>('hamsterbase.layoutService');
