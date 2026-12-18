/** 单次事件订阅的句柄。 */
export interface Disposable {
  /** 取消本次订阅。 */
  dispose(): void;
}

/** 解析器识别出的电子书格式。 */
export type BookFormat = 'epub' | 'txt' | 'pdf' | 'mobi' | 'azw3';

/** 原文位置。请原样保存，并与同一版本的 EbookSource.id 一起使用。 */
export interface Locator {
  /** 定位数据的版本号。 */
  readonly v: 1;
  /** 与字号、视口和分页方式无关的源位置。 */
  readonly source: SourcePoint;
  /** 辅助定位的原文及其上下文。 */
  readonly text?: TextQuote;
  /** 可选的相对阅读进度。 */
  readonly progression?: number;
}

/** 按文档条目、文本记录或原书页定位。offset 由格式解析器生成，char 为局部 UTF-16 偏移。 */
export type SourcePoint =
  | {
      readonly kind: 'entry';
      /** 书内文档路径。 */
      readonly href: string;
      /** 目录索引尚未完成时保留的 EPUB 原始锚点。 */
      readonly fragment?: string;
      /** 文档内的内容块位置。 */
      readonly offset: number;
      /** 内容块内的字符偏移，从 0 开始。 */
      readonly char?: number;
      /** 定位到流式译文时，译文段落内的 UTF-16 字符偏移。 */
      readonly translationChar?: number;
    }
  | {
      readonly kind: 'text';
      /** 文本记录中的源位置。 */
      readonly offset: number;
      /** 内容块内的字符偏移，从 0 开始。 */
      readonly char?: number;
      /** 定位到流式译文时，译文段落内的 UTF-16 字符偏移。 */
      readonly translationChar?: number;
    }
  | {
      readonly kind: 'page';
      /** 原书页码，从 1 开始。 */
      readonly page: number;
      /** 横坐标相对于原页宽度的比例，从左侧起算。 */
      readonly x?: number;
      /** 纵坐标相对于原页高度的比例，从顶部起算。 */
      readonly y?: number;
      /** 页内文字层的字符偏移，从 0 开始。 */
      readonly char?: number;
    };

/** 定位点附近的原文片段。 */
export interface TextQuote {
  /** 从定位点开始的文本。 */
  readonly text: string;
  /** 片段前的文本。 */
  readonly before: string;
  /** 片段后的文本。 */
  readonly after: string;
}

/** 包含起点、不包含终点的原文范围。 */
export interface LocatorRange {
  /** 范围起点。 */
  readonly start: Locator;
  /** 范围终点。 */
  readonly end: Locator;
}

/** 拖选文字到页边时即将触发的自动翻页。 */
export interface SelectionEdge {
  /** 翻向上一页或下一页。 */
  readonly direction: 'previous' | 'next';
  /** 在页边停留多久后触发翻页，单位为毫秒。 */
  readonly delayMs: number;
}

/** 相对阅读视口的点击位置，左上角为 (0, 0)，右下角为 (1, 1)。 */
export interface ReaderTap {
  /** 距左侧的宽度比例。 */
  readonly x: number;
  /** 距顶部的高度比例。 */
  readonly y: number;
}

/** 阅读器中的可见选区。 */
export interface BookSelection {
  /** 可保存为批注的原文范围。 */
  readonly range: LocatorRange;
  /** 选中的原文，可直接用于 BookAnnotation.text。 */
  readonly text: string;
  /** 繁简转换后的可见文字。与原文相同时省略。 */
  readonly displayText?: string;
  /** 相对于宿主文档视口的可见边界，单位为 CSS 像素，可用于定位工具栏。 */
  readonly rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
}

/** 点击正文插图时的图片信息。点中 SVG 内的 image 元素时返回该图片，点中其他图形时返回所在的 SVG。 */
export interface BookImageSelection {
  /** 图片的替代文本，缺失时使用无障碍标签或标题，均缺失时为空字符串。 */
  readonly alt: string;
  /** 原图宽度。内联 SVG 优先使用声明尺寸，缺失时使用 viewBox 或排版尺寸。 */
  readonly width: number;
  /** 原图高度，取值方式同宽度。 */
  readonly height: number;
  /** 点击时图片相对于宿主文档视口的完整边界，单位为 CSS 像素，包含滚出视口的部分。 */
  readonly rect: BookSelection['rect'];
  /** 按需获取可预览或保存的图片。翻页和销毁阅读器后仍可调用。宿主创建的对象 URL 由宿主释放。 */
  getBlob(): Promise<Blob>;
}

/** PDF 裁切区域。各值相对原页归一化，宽高须为正，区域不得超出原页。 */
export interface PageCrop {
  /** 左边界距原页左侧的宽度比例。 */
  readonly x: number;
  /** 上边界距原页顶部的高度比例。 */
  readonly y: number;
  /** 保留宽度占原页宽度的比例。 */
  readonly width: number;
  /** 保留高度占原页高度的比例。 */
  readonly height: number;
}

/** width 适配可用宽度，page 在视口内显示完整页面。 */
export type PdfFit = 'width' | 'page';

/** PDF 的显示、裁切和预渲染设置。 */
export interface PdfLayoutOptions {
  /**
   * 默认 original 保留原色。paper 用 ReaderSettings.background 指定的浅色为整页着色，
   * 包括扫描页。dark 翻转页面明暗并校正色相，background 控制页外背景。
   * 着色会影响照片和插图。原页预览始终保留原色。
   */
  readonly colorMode?: 'original' | 'paper' | 'dark';
  /**
   * 字迹对比度倍数，范围 1 到 3，默认 1。适用于所有 PDF 配色模式。
   * 调高可增强浅色笔画，也会增强扫描底纹，可能损失插图细节。
   */
  readonly contrast?: number;
  /** 相邻原书页的预渲染总数，不含当前可见页。取 0 到 4 的整数，默认 2，0 关闭。 */
  readonly prerenderPages?: number;
  /** 滚动模式默认 width，单页和双页模式默认 page。 */
  readonly fit?: PdfFit;
  /** 所有页面的通用裁切区域，默认显示整页。 */
  readonly crop?: PageCrop;
  /** 奇数页专用裁切区域，优先于 crop。原书页码从 1 开始。 */
  readonly oddCrop?: PageCrop;
  /** 偶数页专用裁切区域，优先于 crop。 */
  readonly evenCrop?: PageCrop;
}

/** 直线、波浪线或高亮。 */
export type AnnotationStyle = 'underline' | 'wavy' | 'highlight';

/** 位置变化原因，依次为初次定位、用户翻页或滚动、导航跳转、布局更新。 */
export type RelocateReason = 'initial' | 'user' | 'navigation' | 'layout';

/** 由宿主保存并传回阅读器的批注。 */
export interface BookAnnotation {
  /** 书内唯一的批注标识，点击批注时原样返回。 */
  readonly id: string;
  /** 对应的原文范围。 */
  readonly range: LocatorRange;
  /** 批注引用的原文。 */
  readonly text: string;
  /** 用户添加的笔记。 */
  readonly note?: string;
  /** 标记样式，默认 underline。 */
  readonly style?: AnnotationStyle;
  /** 标记使用的 CSS 颜色。 */
  readonly color?: string;
}

/** 可按字节区间读取的文件，同一版本的内容应保持不变。 */
export interface EbookSource {
  /** 缓存内唯一的文件版本标识。内容变化时须更换，可使用内容哈希。 */
  readonly id: string;
  /** 含扩展名的文件名，用于格式识别和缺少标题时的回退。 */
  readonly fileName: string;
  /** 文件总字节数，须为正的安全整数。 */
  readonly size: number;
  /**
   * @param offset 起始字节偏移，从 0 开始。
   * @param length 要读取的字节数。
   * @param signal 取消本次读取的信号。
   * @returns 从 offset 开始的 length 个字节。
   */
  read(
    offset: number,
    length: number,
    signal?: AbortSignal
  ): Promise<Uint8Array>;
}

/** 宿主管理容量和淘汰策略。缓存可能包含原文和封面，应按原书权限隔离。 */
export interface KV {
  /** 按 SDK 生成的键读取缓存，未命中时返回 undefined。 */
  get(key: string): Promise<Uint8Array | undefined>;
  /** 将二进制缓存写入指定的键，覆盖已有值。 */
  set(key: string, value: Uint8Array): Promise<void>;
}

/** 独立读取函数和阅读器共用的输入。 */
export interface BookInput {
  /** 电子书文件来源。 */
  readonly source: EbookSource;
  /** 跨调用复用的缓存。进度、批注、排版设置和自定义目录由宿主另行保存。 */
  readonly cache?: KV;
  /** 浏览器同源静态目录，包含 ebook.worker.js、pdf.worker.js、pdfium.wasm 和 pdfium-range.wasm。 */
  readonly assetsBaseUrl?: string;
}

/** 电子书元数据。 */
export interface BookInfo {
  /** 识别出的文件格式。 */
  readonly format: BookFormat;
  /** 书名，缺失时使用文件名生成。 */
  readonly title: string;
  /** 作者列表，缺失时为空数组。 */
  readonly authors: readonly string[];
  /** 书籍语言。 */
  readonly language?: string;
  /** 出版机构。 */
  readonly publisher?: string;
  /** 书籍简介。 */
  readonly description?: string;
  /** 原书记录的出版时间。 */
  readonly publishedAt?: string;
  /** 标识符列表，scheme 为标识体系，value 为标识值。 */
  readonly identifiers: readonly {
    readonly scheme?: string;
    readonly value: string;
  }[];
  /** getBookInfo 读取到的封面图片，可能缺失。 */
  readonly cover?: Blob;
  /** fixed 表示固定版式，reflowable 表示可重排版式。 */
  readonly layout: 'fixed' | 'reflowable';
}

/** 内容页或上下文中的文本块，长段落可能跨页拆分。 */
export interface ContentBlock {
  /** 文本块的原文。 */
  readonly text: string;
  /** 文本块起点，可用于跳转。 */
  readonly location: Locator;
  /** 标题、段落或固定版式的文字。 */
  readonly type: 'heading' | 'paragraph' | 'text';
  /** 已识别标题的层级。 */
  readonly headingLevel?: number;
}

/** 带原文位置的一组内容块。 */
export interface ContentContext {
  /** getPage 返回页起点，readAround 返回传入的定位点。 */
  readonly location: Locator;
  /** 按阅读顺序排列的内容块。没有文字层的扫描页可能为空，SDK 不执行 OCR。 */
  readonly blocks: readonly ContentBlock[];
}

/** 独立于阅读器视口和字号的内容页。 */
export interface ContentPage extends ContentContext {
  /** 内容页码，从 1 开始。 */
  readonly page: number;
}

/** 搜索范围和匹配方式。 */
export interface SearchOptions {
  /** 起始内容页，含该页，默认 1。 */
  readonly fromPage?: number;
  /** 结束内容页，含该页，不能小于起始页，默认搜索到书末。 */
  readonly toPage?: number;
  /** 最多返回的命中数，默认不限。传 0 时不搜索。 */
  readonly limit?: number;
  /** 是否区分大小写，默认 false。 */
  readonly caseSensitive?: boolean;
  /** 逐字忽略中文繁简差异，默认 false。可用于固定版式文字层，摘录和偏移始终基于原文。 */
  readonly ignoreChineseScript?: boolean;
  /** 取消本次搜索的信号。 */
  readonly signal?: AbortSignal;
}

/** 一次搜索命中。 */
export interface SearchHit {
  /** 命中起点所在的内容页码，从 1 开始。 */
  readonly page: number;
  /** 包含命中文本的原文摘录。 */
  readonly excerpt: string;
  /** 命中起点，可直接传入 readAround 或 Reader.goTo。 */
  readonly location: Locator;
  /** 命中在 excerpt 中的起始偏移，从 0 开始，单位为 UTF-16 代码单元。 */
  readonly matchOffset: number;
  /** 命中文本的长度，单位为 UTF-16 代码单元。 */
  readonly matchLength: number;
}

/** 上下文的文字和页数上限。到达书首、书尾或页数上限时可能返回较短的内容。 */
export interface ReadAroundOptions {
  /** 定位点之前的 UTF-16 代码单元数，非负整数，默认 200。 */
  readonly before?: number;
  /** 从定位点开始的 UTF-16 代码单元数，非负整数，默认 500。 */
  readonly after?: number;
  /** 含定位页和空页的总页数上限，正整数，默认 5。偶数时后方多分配一页。 */
  readonly maxPages?: number;
  /** 取消本次上下文读取的信号。 */
  readonly signal?: AbortSignal;
}

/**
 * 读取元数据和可用的封面，无需创建阅读器。
 * @param input 电子书来源及可选缓存。
 * @param signal 取消本次读取的信号。
 */
export declare function getBookInfo(
  input: BookInput,
  signal?: AbortSignal
): Promise<BookInfo>;

/**
 * 统计内容页数。固定版式按原书页计数，可重排书籍首次统计可能需要扫描全书。
 * @param input 电子书来源及可选缓存。
 * @param signal 取消本次统计的信号。
 */
export declare function getPageCount(
  input: BookInput,
  signal?: AbortSignal
): Promise<number>;

/**
 * 读取一页原文。可重排书籍按约 1000 个中日韩字符或单词分页，优先保留段落。
 * @param input 电子书来源及可选缓存。
 * @param page 从 1 开始的内容页码，与阅读器的排版页码相互独立。
 * @param signal 取消本次读取的信号。
 */
export declare function getPage(
  input: BookInput,
  page: number,
  signal?: AbortSignal
): Promise<ContentPage>;

/**
 * 按阅读顺序逐条返回命中，可用 for await 遍历并用 break 提前结束。
 * @param input 电子书来源及可选缓存。
 * @param query 按字面匹配的字符串，空字符串不返回结果。
 * @param options 内容页范围、命中数上限、大小写与繁简匹配规则和取消信号。
 */
export declare function searchBook(
  input: BookInput,
  query: string,
  options?: SearchOptions
): AsyncIterable<SearchHit>;

/**
 * 读取定位点附近的原文。流式书按章节或文本记录局部分页，边界可能与 getPage 不同。
 * @param input 电子书来源及可选缓存。
 * @param location 同一文件版本中的原文位置。
 * @param options 定位点前后的文字长度、页数上限和取消信号。
 */
export declare function readAround(
  input: BookInput,
  location: Locator,
  options?: ReadAroundOptions
): Promise<ContentContext>;

/** 目录项。子项使用相同结构，展示顺序与传入顺序一致。 */
export interface TocItem {
  /** 在同一本书中唯一且稳定的标识。 */
  readonly id: string;
  /** 展示的标题，允许重名。 */
  readonly title: string;
  /** 点击目录项时要跳转的原文位置。 */
  readonly target: Locator;
  /** 下级目录项。 */
  readonly children?: readonly TocItem[];
}

/** 阅读排版和交互设置。调用 setSettings 时省略的字段恢复默认值。 */
export interface ReaderSettings {
  /** 滚动、单页或双页，默认 scroll。双页模式仍按单页计数。 */
  readonly mode?: 'scroll' | 'single' | 'double';
  /** 单页和双页的翻页动画，可选仿真、覆盖、平移或无动画。默认 none。滚动模式及系统偏好减少动态效果时不播放。 */
  readonly pageTurnAnimation?: 'none' | 'curl' | 'cover' | 'slide';
  /** 单页和双页模式下允许滑动翻页，默认关闭。无动画时松手后直接切页。 */
  readonly pageTurnGesture?: boolean;
  /** 指定选区和拖柄的主题色时，由阅读器接管触摸选字并隐藏系统菜单。省略时保留原生选字。 */
  readonly touchSelection?: {
    /** CSS 颜色，选区底色使用该色的半透明版本。 */
    readonly color: string;
    /** 同时接管鼠标拖选和双击选词，默认保留原生鼠标选区。 */
    readonly includeMouse?: boolean;
  };
  /**
   * 可重排正文按原文、简体或繁体显示，默认 original。仅等长替换汉字，参考同分片内的相邻字，多义字可能有误。
   * 跳过固定版式（含 PDF）、code、pre 和标为非中文的内容。目录、批注、getPage 和 readAround 保留原文。
   * setSettings 切换后按原文 UTF-16 偏移重新分页。搜索时可另设 SearchOptions.ignoreChineseScript。
   */
  readonly chineseScript?: 'original' | 'simplified' | 'traditional';
  /** 按下时立即翻页，持续按住指定时间后开始连翻。默认 400 毫秒，正整数。 */
  readonly pageTurnDelayMs?: number;
  /** 连翻间隔，默认 200 毫秒，正整数。渲染未完成时跳过该次，松开后停止触发。 */
  readonly pageTurnIntervalMs?: number;
  /** 正文字体，可传 CSS 字体列表。 */
  readonly fontFamily?: string;
  /** 正文字号，单位为 CSS 像素。 */
  readonly fontSize?: number;
  /** 行高相对于字号的倍数。 */
  readonly lineHeight?: number;
  /** 字间距，单位为 CSS 像素。 */
  readonly letterSpacing?: number;
  /** 段落间距，单位为 em，默认 0.6。 */
  readonly paragraphSpacing?: number;
  /** 段首缩进，单位为 em。默认 auto，按原书排版和段落类型处理。 */
  readonly paragraphIndent?: number | 'auto';
  /** 页面内边距，单位为 CSS 像素。 */
  readonly padding?: number;
  /** 正文的 CSS 颜色。 */
  readonly color?: string;
  /** 阅读区域的 CSS 背景。 */
  readonly background?: string;
  /**
   * EPUB、MOBI 和 AZW3 的正文插图配色。默认 original 保留原色。
   * paper 将图片与浅色纸张正片叠底，dark 翻转明暗并校正色相。
   * 照片颜色也会变化。书库封面、文字、批注和 PDF 不受影响。
   */
  readonly imageColorMode?: 'original' | 'paper' | 'dark';
  /** 正文插图的对比度倍数，范围 1 到 3，默认 1。独立于插图配色和 PDF 对比度。 */
  readonly imageContrast?: number;
  /** 固定版式的缩放倍数，须为有限正数，默认 1。 */
  readonly zoom?: number;
  /** PDF 专用布局设置。 */
  readonly pdf?: PdfLayoutOptions;
}

/** 创建阅读器时的初始配置，继承 BookInput 的来源、缓存和资源路径。 */
export interface ReaderOptions extends BookInput {
  /** 挂载阅读器的 DOM 容器，需要可用的宽度和高度。 */
  readonly container: HTMLElement;
  /** 翻页时的纸面范围。container 包含容器的内边距，正文仍在内容区排版。默认 page，PDF 仅翻动纸张。 */
  readonly pageTurnArea?: 'page' | 'container';
  /** 在分页纸面绘制非交互的页眉、页脚。预览相邻页时也会调用，不改变阅读进度。 */
  readonly renderPageMargin?: (
    layer: HTMLElement,
    position: Pick<ReaderLocation, 'locator' | 'currentTocId' | 'page'>
  ) => void;
  /** 读者开始翻页或滚动正文时通知宿主，便于收起工具栏。 */
  readonly onReadingGesture?: () => void;
  /** 由阅读器绑定和清理事件的原生按钮，支持鼠标、触屏、回车和空格长按。 */
  readonly pageTurnButtons?: {
    /** 上一页按钮，无需再绑定翻页事件。 */
    readonly previous: HTMLButtonElement;
    /** 下一页按钮，无需再绑定翻页事件。 */
    readonly next: HTMLButtonElement;
    /** 按钮或方向键翻页失败时接收异常。 */
    readonly onError?: (error: unknown) => void;
  };
  /** 初始排版和交互设置。 */
  readonly settings?: ReaderSettings;
  /** 打开时恢复的原文位置。 */
  readonly position?: Locator;
  /** 初始批注列表。 */
  readonly annotations?: readonly BookAnnotation[];
  /** 自定义目录。空数组表示空目录，省略时使用默认目录。 */
  readonly customToc?: readonly TocItem[];
}

/** 阅读器当前状态。首屏就绪、索引完成和阅读页码可用是不同阶段。 */
export interface ReaderState {
  /** 打开中、首屏就绪、打开失败或已销毁。 */
  readonly status: 'loading' | 'ready' | 'error' | 'disposed';
  /** 打开失败时的异常。 */
  readonly error?: EbookError;
  /** 已读取的书籍元数据。如需封面，请调用 getBookInfo。 */
  readonly info?: BookInfo;
  /** 当前使用的目录树。 */
  readonly toc: readonly TocItem[];
  /** 目录来源，依次为原书、自动识别、回退目录、自定义目录。 */
  readonly tocSource: 'original' | 'detected' | 'fallback' | 'custom';
  /** 索引进度。PDF 首屏就绪时已取得页数和目录，各页文字仍按需解析。 */
  readonly indexStatus: 'pending' | 'building' | 'complete' | 'failed';
}

/** 当前原文位置及其在本次排版中的阅读页码。 */
export interface ReaderLocation {
  /** 可用于保存阅读进度和下次恢复的位置。 */
  readonly locator: Locator;
  /** 本次位置变化的原因。 */
  readonly reason: RelocateReason;
  /** 与原文位置匹配的目录项标识，未匹配时为空。 */
  readonly currentTocId?: string;
  /** 滚动模式下的纵向滚动位置与视口高度，单位为 CSS 像素。 */
  readonly scroll?: { readonly top: number; readonly height: number };
  /** 视口或字号变化后可能重新分页。滚动模式按同尺寸单页测量。 */
  readonly page: {
    /** 分页计算中、已完成或失败。 */
    readonly status: 'calculating' | 'ready' | 'failed';
    /** 当前阅读页码，从 1 开始。已测量到当前位置时可先于总页数返回。 */
    readonly current?: number;
    /** 阅读总页数，分页就绪后可用。 */
    readonly total?: number;
  };
}

/** PDF 原页预览图的尺寸上限，按原页比例缩放。 */
export interface PagePreviewOptions {
  /** 最大宽度，单位为像素，默认 600。 */
  readonly maxWidth?: number;
  /** 最大高度，单位为像素，默认 800。 */
  readonly maxHeight?: number;
  /** 取消本次预览的信号。 */
  readonly signal?: AbortSignal;
}

/** 传入监听函数订阅事件，调用返回值的 dispose() 取消订阅。 */
export type Event<T> = (listener: (value: T) => void) => Disposable;

/** 显示原文、双语或仅译文。PDF 双语模式左侧显示一张原页，右侧显示对应译文。 */
export type TranslationMode = 'original' | 'bilingual' | 'translated';

/** 段落的翻译状态。译文作为纯文本显示，失败时允许读者请求重试。 */
export type TranslationState =
  | { readonly status: 'pending' | 'translating' }
  | { readonly status: 'failed'; readonly error?: string }
  | { readonly status: 'translated'; readonly text: string };

/** 按原文段落标识更新翻译状态。 */
export interface TranslationUpdate {
  readonly id: string;
  readonly state: TranslationState;
}

/** 待翻译的原文段落。id 在同一本书内稳定，hash 为原文的 SHA-256 十六进制摘要。 */
export interface TranslationBlock {
  readonly id: string;
  readonly hash: string;
  readonly text: string;
  readonly type: ContentBlock['type'];
  readonly range: LocatorRange;
  readonly language?: string;
}

/** 取文范围。visible 取可见段落或可见 PDF 原页，after 从指定位置向后取 characters 个 Unicode 码点并补齐末段。chapter 默认取当前章节，page 使用从 1 开始的 PDF 页码，range 取与原文范围相交的段落。 */
export type TranslationScope =
  | { readonly scope: 'visible' }
  | {
      readonly scope: 'after';
      readonly location: Locator;
      readonly characters: number;
    }
  | { readonly scope: 'chapter'; readonly tocId?: string }
  | { readonly scope: 'page'; readonly page?: number }
  | { readonly scope: 'range'; readonly range: LocatorRange };

/** 提取的原文。可用 range.end 作为下次向后取文的起点，无文字时返回空段落列表。 */
export interface TranslationContent {
  /** 取文时阅读位置所在段落或此位置之后的第一段。 */
  readonly currentBlockId?: string;
  readonly title?: string;
  readonly range?: LocatorRange;
  readonly blocks: readonly TranslationBlock[];
}

/** 请求中的一个原文片段。同一段的 count 个译文片段按 index 顺序拼接。 */
export interface TranslationPart {
  readonly id: string;
  readonly text: string;
  /** 长段内的片段序号，从 0 开始。 */
  readonly index: number;
  readonly count: number;
}

/**
 * 按原文顺序分批，长段优先在句末拆分。
 * @param blocks 要翻译的段落标识及原文。
 * @param options 每批最多容纳的 Unicode 码点数和片段数，默认分别为 4000 和 30。
 */
export declare function createTranslationBatches(
  blocks: readonly Pick<TranslationBlock, 'id' | 'text'>[],
  options?: { maxCharacters?: number; maxBlocks?: number }
): TranslationPart[][];

/** 浏览器阅读器实例。 */
export interface Reader {
  /** 当前状态，创建后即可读取。 */
  readonly state: ReaderState;
  /** 首次定位前可能为 undefined。 */
  readonly location?: ReaderLocation;
  /** 等待首屏和当前视口的排版完成，不等待全书分页。打开、排版失败或等待期间销毁时拒绝。 */
  whenReady(): Promise<void>;
  /** 移除监听、取消阅读器的后台任务并释放资源。可重复调用。 */
  dispose(): Promise<void>;
  /** 清除选区并翻到下一页。 */
  nextPage(): Promise<void>;
  /** 清除选区并翻到上一页。 */
  prevPage(): Promise<void>;
  /** @param target 原文位置或从 1 开始的阅读页码。传页码时会等待分页完成。 */
  goTo(target: Locator | number): Promise<void>;
  /** @param options 提取原文的范围及可选取消信号。宿主决定翻译时机和预读字数并调用翻译服务。 */
  getTranslationContent(
    options: TranslationScope & { signal?: AbortSignal }
  ): Promise<TranslationContent>;
  /** @param mode 显示方式。切换时保留已有译文，默认只显示原文。 */
  setTranslationMode(mode: TranslationMode): void;
  /** @param items 完整替换所有翻译状态。 */
  setTranslations(items: readonly TranslationUpdate[]): void;
  /** @param items 按段落标识增量更新翻译状态。 */
  updateTranslations(items: readonly TranslationUpdate[]): void;
  /** @param ids 要移除的段落标识，省略时清除全部翻译状态。 */
  clearTranslations(ids?: readonly string[]): void;
  /** 读者点击重试时通知宿主失败段落的标识。 */
  readonly onDidRequestTranslationRetry: Event<string>;
  /** @param settings 完整替换当前设置，省略的字段恢复默认值。 */
  setSettings(settings: ReaderSettings): void;
  /** @param annotations 完整替换批注列表，传空数组清除全部批注。 */
  setAnnotations(annotations: readonly BookAnnotation[]): void;
  /** 获取批注在宿主视口中的可见边界，单位为 CSS 像素。批注不可见时返回 undefined。 */
  getAnnotationRect(id: string): BookSelection['rect'] | undefined;
  /** 清除当前文字选区。 */
  clearSelection(): void;
  /** @param toc 完整替换目录，传空数组显示空目录，传 undefined 恢复默认目录。 */
  setCustomToc(toc: readonly TocItem[] | undefined): void;
  /** @param location 要查询的原文位置。分页尚不可用时返回 undefined。 */
  getPageNumber(location: Locator): number | undefined;
  /**
   * 获取 PDF 原页预览图，保持当前阅读位置。
   * @param page 从 1 开始的 PDF 原书页码。
   * @param options 预览图尺寸上限和取消信号。
   */
  getPagePreview(page: number, options?: PagePreviewOptions): Promise<Blob>;
  /** 打开状态、索引或目录变化时通知。 */
  readonly onDidChangeState: Event<ReaderState>;
  /** 定位、翻页、滚动或排版变化时通知。 */
  readonly onDidRelocate: Event<ReaderLocation>;
  /** 点击正文普通区域时通知。链接、插图、批注、选字和滑动操作不会触发。 */
  readonly onDidTap: Event<ReaderTap>;
  /** 选区变化时通知，清空或移出可见区域时传入 undefined。 */
  readonly onDidChangeSelection: Event<BookSelection | undefined>;
  /** 拖选到页边时通知自动翻页方向和延迟，取消提示时传入 undefined。 */
  readonly onDidChangeSelectionEdge: Event<SelectionEdge | undefined>;
  /** 点击批注时传入批注标识。 */
  readonly onDidSelectAnnotation: Event<string>;
  /** 点击外部链接时传入目标网址，由宿主决定是否打开。 */
  readonly onDidSelectExternalLink: Event<string>;
  /** 点击正文图片或内联 SVG 时通知。链接优先，拖选文字和 PDF 页面不触发。 */
  readonly onDidSelectImage: Event<BookImageSelection>;
}

/**
 * 在浏览器中创建阅读器，同步返回实例。调用 whenReady() 等待首屏就绪。
 * @param options 书籍来源、挂载容器及可选的阅读配置。
 */
export declare function createReader(options: ReaderOptions): Reader;

/** 电子书操作失败时抛出的错误。 */
export declare class EbookError extends Error {
  /** 用于区分失败原因的错误码。 */
  readonly code: ErrorCode;
  /** 原始异常，部分错误没有底层异常。 */
  readonly cause?: unknown;
  /** 读取来源失败或操作被取消时为 true。 */
  readonly retryable: boolean;
  /**
   * @param code 错误码。
   * @param message 错误描述。
   * @param cause 可选的原始异常。
   */
  constructor(code: ErrorCode, message: string, cause?: unknown);
}

/** 依次表示格式未知、版权保护、功能不支持、数据或参数无效、读取失败、超出资源预算、操作取消。 */
export type ErrorCode =
  | 'unknown-format'
  | 'drm'
  | 'unsupported'
  | 'corrupted'
  | 'source-failed'
  | 'budget-exceeded'
  | 'aborted';

/** 会话的阅读位置。普通排版和远程恢复只更新界面，不回写进度。 */
export interface EbookProgress {
  readonly location: ReaderLocation;
  readonly ratio?: number;
  /** 用户翻阅或宿主主动跳转。 */
  readonly moved: boolean;
  /** 主动翻阅，或首次分页完成后补齐上次主动翻阅的准确比例。 */
  readonly shouldSave: boolean;
}

/** 由宿主按主题选择的标记颜色。 */
export interface EbookMarkTheme {
  readonly dark: boolean;
  readonly searchBorder: string;
  readonly colors: Readonly<Record<string, { highlight: string; underline: string }>>;
  readonly pageFrame?: { border: string; shadow: string };
}

/** 在基础阅读器上管理阅读进度、目录和临时搜索标记。 */
export interface EbookReader extends Reader {
  /** 当前正文文档，供宿主绑定键盘和无障碍交互。 */
  readonly readingDocument?: Document;
  /** 获取当前可见的搜索标记范围。 */
  readonly searchHitRect?: BookSelection['rect'];
  /** 位置变化时通知，包含是否需要保存进度。 */
  readonly onDidChangeProgress: Event<EbookProgress>;
  /** 恢复其他设备的进度，不触发主动跳转的保存逻辑。 */
  restorePosition(at: Locator): Promise<void>;
  /** 比较两个原文位置，无法确定先后时返回 undefined。 */
  compareLocations(a: Locator, b: Locator): number | undefined;
  /** 依据当前阅读模式比较目标和当前可见位置。 */
  compareToReadingPosition(at: Locator): number | undefined;
  /** 查询原文位置所属的目录项。 */
  chapterOf(at: Locator): TocItem | undefined;
  /** 复用当前书籍的来源和缓存，关闭时取消搜索。 */
  search(query: string, options?: SearchOptions): AsyncIterable<SearchHit>;
  /** 跳到命中并显示临时标记，省略参数时仅清除临时标记。 */
  showSearchHit(hit?: SearchHit): Promise<void>;
  /** 设置批注和搜索结果配色。 */
  setMarkTheme(theme: EbookMarkTheme): void;
  /** 短暂强调可见批注，遵循系统的减少动态效果设置。 */
  flashAnnotation(id: string): void;
}

/** 打开带进度管理与书内搜索的阅读会话，使用 dispose 释放。
 * @param options 书籍来源、阅读容器、初始进度和排版设置。
 */
export declare function openEbookReader(options: ReaderOptions): EbookReader;
