import type { TranslationMode } from '@/base/webpage-translation/translationConfig';
import type { WebpageSnapshotFormat } from '@/core/documentModels';

/**
 * 产品端匿名漏斗埋点定义（单文件集中导出，不含任何用户隐私数据）。
 *
 * 约定：
 * - 所有事件名与参数白名单均集中于此文件，业务代码统一引用 `ANALYTICS_EVENTS` 上报。
 * - 所有参数仅允许预定义枚举或布尔值，严禁上报网页标题、网址、正文、搜索词、
 *   批注文本、本地路径、存储凭据、账号邮箱或 App Store 商店地区等信息。
 */

/** 资料库初始化完成方式。 */
export type LibrarySetupAction = 'create' | 'restore' | 'experience';
/** 资料库存储类型。 */
export type LibrarySetupStorage = 'folder' | 's3' | 'google-drive' | 'memory';
/** 建库或恢复使用的连接方式（云端建库/恢复时填写）。 */
export type LibrarySetupMethod = 'manual' | 'qr' | 'pair' | 'oauth';

/** 网页保存来源。 */
export type WebpageSaveSource =
  | 'file'
  | 'url'
  | 'capture'
  | 'share'
  | 'clipboard'
  | 'extension'
  | 'bookmark_upgrade'
  | 'hamsterbase_import'
  | 'hamsterbase_folder_import'
  | 'inbox_http'
  | 'inbox_folder';
/** 网页保存格式。 */
export type WebpageSaveFormat = WebpageSnapshotFormat | 'bookmark';
/** 单次保存篇数分桶。 */
export type WebpageSaveCountBucket = '1' | '2-5' | '6-20' | '21+';

/** 网页打开触发方式（区分主动打开与自动预览）。 */
export type WebpageOpenTrigger = 'user' | 'auto';
/** 搜索范围。 */
export type SearchScope = 'metadata' | 'fulltext';
/** 账户认证动作。 */
export type AccountAuthAction = 'login' | 'register';
/** 账户页外链升级目标。 */
export type AccountUpgradeTarget = 'pricing' | 'redeem';
/** 触发 200 篇免费保存上限的来源。 */
export type FreeLimitSource =
  | 'upload_dialog'
  | 'url_import'
  | 'capture'
  | 'share'
  | 'extension'
  | 'file';

/** 全量产品埋点 Key 常量表：所有事件名统一在此查看。 */
export const ANALYTICS_EVENTS = {
  /** 漏斗 1（建库激活）：完成新建资料库、恢复已有资料库或进入体验模式。 */
  LIBRARY_SETUP_COMPLETE: 'library_setup_complete',
  /** 漏斗 2（内容摄入）：成功向资料库保存或导入网页（不含去重忽略与体验库预置样本）。 */
  WEBPAGE_SAVED: 'webpage_saved',
  /** 漏斗 3（阅读与黏性）：在阅读器中打开网页。 */
  WEBPAGE_OPENED: 'webpage_opened',
  /** 漏斗 3（阅读与黏性）：成功创建高亮或批注笔记。 */
  ANNOTATION_CREATED: 'annotation_created',
  /** 漏斗 3（阅读与黏性）：执行搜索会话（点击结果或离开搜索）。 */
  SEARCH_USED: 'search_used',
  /** 漏斗 3（阅读与黏性）：在阅读器中开启文章翻译（或未配置时触发引导）。 */
  TRANSLATION_ENABLED: 'translation_enabled',
  /** 漏斗 4（跨端恢复）：在桌面或网页端设置页成功生成并展示 S3 连接二维码。 */
  SYNC_QR_SHOWN: 'sync_qr_shown',
  /** 漏斗 4（跨端恢复）：在移动端恢复页成功扫描连接二维码并导入表单。 */
  SYNC_QR_SCANNED: 'sync_qr_scanned',
  /** 漏斗 4（跨端恢复）：在设置页成功生成并展示 S3 一次性配对码。 */
  SYNC_PAIR_SHOWN: 'sync_pair_shown',
  /** 漏斗 4（跨端恢复）：在恢复页通过一次性配对码成功解密并导入表单。 */
  SYNC_PAIR_RECEIVED: 'sync_pair_received',
  /** 功能开关：在桌面端设置中开启或关闭本地收件箱 HTTP 服务。 */
  INBOX_SERVER_TOGGLED: 'inbox_server_toggled',
  /** 漏斗 5（商业化转化）：HamsterBase Cloud 账户登录或注册成功。 */
  ACCOUNT_AUTH_SUCCESS: 'account_auth_success',
  /** 漏斗 5（商业化转化）：在账户页点击「立即购买」或「兑换订单」外链。 */
  ACCOUNT_UPGRADE_CLICK: 'account_upgrade_click',
  /** 独立观测：触发免费版单资料库 200 篇保存上限拦截。 */
  FREE_LIMIT_REACHED: 'free_limit_reached',
} as const;

/** 每个埋点 Key 对应的强类型参数白名单。 */
export interface AnalyticsEventMap {
  readonly [ANALYTICS_EVENTS.LIBRARY_SETUP_COMPLETE]: {
    readonly action: LibrarySetupAction;
    readonly storage: LibrarySetupStorage;
    readonly method?: LibrarySetupMethod;
  };
  readonly [ANALYTICS_EVENTS.WEBPAGE_SAVED]: {
    readonly source: WebpageSaveSource;
    readonly format: WebpageSaveFormat;
    readonly count_bucket: WebpageSaveCountBucket;
  };
  readonly [ANALYTICS_EVENTS.WEBPAGE_OPENED]: {
    readonly source: WebpageOpenTrigger;
  };
  readonly [ANALYTICS_EVENTS.ANNOTATION_CREATED]: {
    readonly has_note: boolean;
  };
  readonly [ANALYTICS_EVENTS.SEARCH_USED]: {
    readonly scope: SearchScope;
    readonly has_result: boolean;
    readonly clicked_result: boolean;
  };
  readonly [ANALYTICS_EVENTS.TRANSLATION_ENABLED]: {
    readonly configured: boolean;
    readonly display_mode?: TranslationMode;
  };
  readonly [ANALYTICS_EVENTS.SYNC_QR_SHOWN]: undefined;
  readonly [ANALYTICS_EVENTS.SYNC_QR_SCANNED]: undefined;
  readonly [ANALYTICS_EVENTS.SYNC_PAIR_SHOWN]: undefined;
  readonly [ANALYTICS_EVENTS.SYNC_PAIR_RECEIVED]: undefined;
  readonly [ANALYTICS_EVENTS.INBOX_SERVER_TOGGLED]: {
    readonly enabled: boolean;
  };
  readonly [ANALYTICS_EVENTS.ACCOUNT_AUTH_SUCCESS]: {
    readonly action: AccountAuthAction;
    readonly unlocked: boolean;
  };
  readonly [ANALYTICS_EVENTS.ACCOUNT_UPGRADE_CLICK]: {
    readonly target: AccountUpgradeTarget;
  };
  readonly [ANALYTICS_EVENTS.FREE_LIMIT_REACHED]: {
    readonly source: FreeLimitSource;
  };
}

export type AnalyticsEventName = keyof AnalyticsEventMap;
export type AnalyticsEventValue = string | number | boolean;
export type AnalyticsEventPayload = Readonly<Record<string, AnalyticsEventValue | undefined>>;

export type AnalyticsTrackArgs<K extends AnalyticsEventName> =
  AnalyticsEventMap[K] extends undefined ? [event: K] : [event: K, data: AnalyticsEventMap[K]];

/** 把单次导入篇数归入分桶，避免上报精确数量。 */
export function webpageSaveCountBucket(count: number): WebpageSaveCountBucket {
  if (count <= 1) return '1';
  if (count <= 5) return '2-5';
  if (count <= 20) return '6-20';
  return '21+';
}
