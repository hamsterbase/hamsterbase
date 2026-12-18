import type { CatalogEntry, SmartView } from '@hamsterbase/domain';
import type { ReaderAnnotation } from '@/core/readerAnnotations';
import { MenuId } from '@hamsterbase/workbench';

/** 资料库菜单的上下文：打开设置时需要保留返回位置，由菜单所在组件提供。 */
export interface LibraryMenuContext {
  readonly openSettings: (event: unknown) => void;
}

/** 批注卡片菜单的上下文：卡片内的进行中状态与编辑状态由卡片提供。 */
export interface AnnotationCardMenuContext {
  readonly annotation: Pick<ReaderAnnotation, 'text' | 'note'>;
  readonly busy: boolean;
  /** 在卡片的进行中状态下执行，失败时显示在卡片内。 */
  readonly run: (action: () => Promise<void>) => Promise<void>;
  readonly closeMenu: () => void;
  readonly startEdit: () => void;
  readonly delete: () => Promise<void>;
}

/** 网页操作菜单的上下文：阅读区工具栏额外传入翻译状态与选项弹层入口。 */
export interface WebpageActionsMenuContext {
  readonly webpage: CatalogEntry;
  readonly row: boolean;
  readonly deleted?: boolean;
  readonly translation?: {
    readonly active: boolean;
    readonly disabled: boolean;
    readonly openOptions: () => void;
  };
}

export const desktopMenus = {
  library: new MenuId<LibraryMenuContext>('desktop.libraryMenu'),
  webpageActions: new MenuId<WebpageActionsMenuContext>('desktop.webpageActions'),
  smartView: new MenuId<SmartView>('desktop.smartView'),
  annotationCard: new MenuId<AnnotationCardMenuContext>('desktop.annotationCardMenu'),
} as const;
