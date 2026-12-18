export type SupportedLocale = 'zh-CN' | 'en-US' | 'ja-JP' | 'de-DE';

export interface LocaleOption {
  readonly value: SupportedLocale;
  readonly label: string;
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en-US', label: 'English' },
  { value: 'ja-JP', label: '日本語' },
  { value: 'de-DE', label: 'Deutsch' },
];

export const messages = {
  'zh-CN': {
    'meta.title': '网页快照转换器 — Markdown、长图与 PDF',
    'meta.description':
      '在浏览器本地将 HTML、MHTML、SingleFile、WebArchive 网页快照转换为干净的 Markdown、长图和 PDF。',
    'brand.name': '网页快照转换器',
    'brand.tagline': 'HTML 快照转 Markdown · 长图 · PDF',
    'brand.github': 'GitHub 开源',
    'brand.localBadge': '100% 本地浏览器处理',
    'toolbar.view.reader': '阅读预览',
    'toolbar.view.original': '原始快照',
    'toolbar.view.markdown': 'Markdown',
    'toolbar.copyMarkdown': '复制 Markdown',
    'toolbar.downloadMarkdown': '下载 .md',
    'toolbar.downloadZip': '下载 .zip',
    'toolbar.downloadZipTooltip': '导出 Markdown 与本地图片（assets/）压缩包，使用相对路径链接',
    'toolbar.exportImage': '导出长图',
    'toolbar.exportPdf': '导出 PDF',
    'toolbar.themeLight': '浅色',
    'toolbar.themeDark': '深色',
    'toolbar.language': '界面语言',
    'input.title': '网页快照输入',
    'input.dropTitle': '拖放网页快照文件到这里',
    'input.dropHint':
      '支持 .html / .htm / .mhtml / .mht / .webarchive（SingleFile、Chrome、Safari）',
    'input.chooseFile': '选择快照文件',
    'input.samplesTitle': '快速体验示例',
    'input.sample.xThread': 'X 帖子与评论串',
    'input.sample.xThreadDesc': '模拟 X / Twitter 网页快照，含配图与多条回复',
    'input.sample.reddit': 'Reddit 讨论帖',
    'input.sample.redditDesc': '模拟 Reddit 社区网页快照，含正文与嵌套讨论',
    'input.sample.xArticle': 'X 长文章',
    'input.sample.xArticleDesc': '模拟 X Article 网页快照，含头图与章节排版',
    'input.exportOptions': '导出与排版',
    'input.paperTheme': '纸张主题',
    'input.paper.paper': '纯白',
    'input.paper.quiet': '静灰',
    'input.paper.sepia': '暖纸',
    'input.paper.green': '护眼绿',
    'input.paper.night': '夜间',
    'input.exportWidth': '长图宽度',
    'input.watermark': '长图 / PDF 底部显示 HamsterBase 署名',
    'input.frontmatter': 'Markdown 包含 YAML Frontmatter',
    'status.parsing': '正在解析网页快照…',
    'status.fileLoaded': '当前文件：{name}',
    'empty.title': '放入网页快照，立即转换为 Markdown、长图或 PDF',
    'empty.description':
      '文件完全在当前浏览器内存中解析，不会上传到任何服务器。支持 SingleFile、Chrome MHTML 与 Safari WebArchive。',
    'empty.action': '加载示例快照',
    'error.unsupportedFile': '不支持的文件格式，请上传 .html、.mhtml 或 .webarchive 快照。',
    'error.emptyContent': '未能从该 HTML 快照中识别出正文内容，请检查源文件是否完整。',
    'error.parseFailed': '解析失败：{reason}',
    'error.zipExportFailed': 'ZIP 导出失败：{reason}',
    'error.imageExportFailed': '长图导出失败：{reason}',
    'error.pdfExportFailed': '无法打开打印视图，请检查浏览器弹窗/打印权限。',
    'toast.copied': '已复制 Markdown 到剪贴板',
    'toast.markdownDownloaded': '已下载 Markdown 文件',
    'toast.zipDownloaded': '已下载 ZIP（含 {count} 张本地图片）',
    'toast.zipDownloadedOne': '已下载 ZIP（含 1 张本地图片）',
    'toast.zipDownloadedNoImages': '已下载 Markdown ZIP 压缩包',
    'toast.imageExported': '长图 PNG 已导出',
    'toast.imageClamped': '页面较长，已按浏览器画布上限缩放导出 PNG',
    'toast.pdfReady': '已唤起打印视图，可选择“另存为 PDF”',
    'toast.close': '关闭提示',
    'common.close': '关闭',
    'common.cancel': '取消',
    'input.privacyNote': '文件只在本机浏览器中解析，不会上传',
    'report.entry': '解析有问题？',
    'report.errorLink': '反馈这个问题',
    'report.title': '帮我们改进这个网站的解析',
    'report.description':
      '正文缺失、图片丢失或格式错乱？在 GitHub 提交 issue 并附上快照，我们会针对这个网站优化解析规则。',
    'report.step1':
      '点击“去 GitHub 提交”，原网址、快照格式和浏览器信息已经预先填好，提交前可以修改。',
    'report.step2':
      '把快照文件压缩成 .zip，拖进 issue 的输入框。GitHub 不支持直接上传 .mhtml 和 .webarchive。',
    'report.step3': '简单描述哪里不对，附上截图会更好。',
    'report.publicWarning':
      'GitHub issue 是公开的，任何人都能看到。登录状态下保存的快照可能包含用户名、私信、订单等个人信息，这类快照请不要上传，只提供原网址即可。',
    'report.submit': '去 GitHub 提交',
    'report.issueTitle': '[网页快照转换] {host} 解析效果不理想',
    'report.unknownHost': '未知网站',
    'report.urlMissing': '（未识别到，请手动填写）',
    'report.engine.hast': 'HamsterBase 解析器',
    'report.engine.readability': '通用正文提取（Readability）',
    'report.engine.failed': '解析失败（{code}）',
    'report.issueBody':
      '**原网址**：{url}\n**快照格式**：{format}\n**解析方式**：{engine}\n**浏览器**：{browser}\n\n**哪里不对？**\n<!-- 例如：正文缺失、图片丢失、代码块错乱、混入了导航或广告。附上截图会很有帮助。 -->\n\n\n**快照文件**\n<!-- 请先把快照压缩成 .zip 再拖到这里。issue 是公开的，包含个人信息的快照请不要上传。 -->\n',
    'faq.title': '常见问题',
    'faq.upload.q': '我的文件会上传到服务器吗？',
    'faq.upload.a':
      '不会。解析、转换和导出全部在你的浏览器里完成，页面没有上传接口，也不会在服务器上保存你的文件。如果快照里引用了外部图片，浏览器会像打开普通网页一样直接加载这些图片。',
    'faq.formats.q': '支持哪些快照格式？怎么保存网页快照？',
    'faq.formats.a':
      '支持 .html、.htm、.mhtml、.mht 和 .webarchive。推荐用 SingleFile 扩展保存为 .html；也可以在 Chrome 或 Edge 里“另存为”并选择“网页，单个文件”得到 .mhtml，或在 Safari 里“存储为”并选择“网页归档”得到 .webarchive。',
    'faq.markdown.q': '转换出的 Markdown 包含哪些内容？',
    'faq.markdown.a':
      '页面里有的标题、作者、发布时间和原网址都会保留，正文里的标题层级、列表、引用、代码块、表格和图片也会一并转换。导航栏、侧边栏、广告等页面杂项会被去掉。点击“下载 .zip”可将快照中内嵌的图片提取到 assets/ 目录并以相对路径链接，方便直接放入 Obsidian 等本地笔记库。',
    'faq.export.q': '长图和 PDF 有什么区别？',
    'faq.export.a':
      '长图（PNG）把整篇内容渲染成一张图片，适合发到聊天软件或社交平台；内容特别长时会按浏览器画布上限自动缩小。PDF 通过浏览器的打印功能生成：点击“导出 PDF”后，在打印对话框里选择“另存为 PDF”，导出的文字可以选中和搜索。',
    'faq.quality.q': '解析效果不好怎么办？',
    'faq.quality.a':
      '转换你自己的快照后，预览上方会出现“{entry}”按钮，点击它就能到 GitHub 提交 issue，原网址等信息会自动填好。如果快照里没有个人信息，可以把它压缩成 .zip 一起上传，我们会针对这个网站改进解析规则。',
    'faq.account.q': '需要注册或付费吗？',
    'faq.account.a': '不需要。打开网页就能直接使用，不用注册账号，也没有使用次数限制。',
    'faq.hamsterbase.q': '这个工具和 HamsterBase 是什么关系？',
    'faq.hamsterbase.a':
      '它使用的是 HamsterBase 的网页解析引擎。如果你想自动保存网页快照，并且离线全文检索、高亮批注，可以试试 HamsterBase 应用。',
    'cta.text': '想自动保存网页快照、离线全文检索、高亮批注？试试 HamsterBase',
    'cta.highlights': '全平台同步 · 一次买断 · 本地优先 · 端到端加密',
    'cta.link': 'https://hamsterbase.com/zh/',
    'watermark.credit': 'Powered by HamsterBase',
  },
  'en-US': {
    'meta.title': 'Web Snapshot Converter — Markdown, Image & PDF',
    'meta.description':
      'Convert HTML, MHTML, SingleFile, and WebArchive snapshots into clean Markdown, long PNG images, and printable PDFs locally in your browser.',
    'brand.name': 'Web Snapshot Converter',
    'brand.tagline': 'HTML Snapshot to Markdown · Image · PDF',
    'brand.github': 'Open Source',
    'brand.localBadge': '100% Local in Browser',
    'toolbar.view.reader': 'Reader',
    'toolbar.view.original': 'Original',
    'toolbar.view.markdown': 'Markdown',
    'toolbar.copyMarkdown': 'Copy Markdown',
    'toolbar.downloadMarkdown': 'Download .md',
    'toolbar.downloadZip': 'Download .zip',
    'toolbar.downloadZipTooltip':
      'Export Markdown with local images in assets/ as a ZIP archive with relative links',
    'toolbar.exportImage': 'Export PNG',
    'toolbar.exportPdf': 'Export PDF',
    'toolbar.themeLight': 'Light',
    'toolbar.themeDark': 'Dark',
    'toolbar.language': 'Language',
    'input.title': 'Snapshot Input',
    'input.dropTitle': 'Drop a webpage snapshot here',
    'input.dropHint':
      'Supports .html / .htm / .mhtml / .mht / .webarchive (SingleFile, Chrome, Safari)',
    'input.chooseFile': 'Choose Snapshot',
    'input.samplesTitle': 'Try a Sample',
    'input.sample.xThread': 'X Post & Replies',
    'input.sample.xThreadDesc': 'Sample X / Twitter snapshot with image & replies',
    'input.sample.reddit': 'Reddit Discussion',
    'input.sample.redditDesc': 'Sample Reddit community snapshot with nested comments',
    'input.sample.xArticle': 'X Long-Form Article',
    'input.sample.xArticleDesc': 'Sample X Article snapshot with banner & sections',
    'input.exportOptions': 'Typography & Export',
    'input.paperTheme': 'Paper Theme',
    'input.paper.paper': 'Paper',
    'input.paper.quiet': 'Quiet',
    'input.paper.sepia': 'Sepia',
    'input.paper.green': 'Green',
    'input.paper.night': 'Night',
    'input.exportWidth': 'Image Width',
    'input.watermark': 'Show HamsterBase footer credit on PNG / PDF',
    'input.frontmatter': 'Include YAML frontmatter in Markdown',
    'status.parsing': 'Parsing webpage snapshot…',
    'status.fileLoaded': 'File: {name}',
    'empty.title': 'Drop a webpage snapshot to export Markdown, PNG, or PDF',
    'empty.description':
      'Everything runs locally inside your browser—zero uploads, zero servers. Works with SingleFile, Chrome MHTML, and Safari WebArchive.',
    'empty.action': 'Load Sample Snapshot',
    'error.unsupportedFile': 'Unsupported file type. Please upload .html, .mhtml, or .webarchive.',
    'error.emptyContent': 'Could not extract readable content from this snapshot.',
    'error.parseFailed': 'Conversion failed: {reason}',
    'error.zipExportFailed': 'ZIP export failed: {reason}',
    'error.imageExportFailed': 'PNG export failed: {reason}',
    'error.pdfExportFailed': 'Unable to open print view. Please check browser print permissions.',
    'toast.copied': 'Markdown copied to clipboard',
    'toast.markdownDownloaded': 'Markdown file downloaded',
    'toast.zipDownloaded': 'ZIP downloaded with {count} local images',
    'toast.zipDownloadedOne': 'ZIP downloaded with 1 local image',
    'toast.zipDownloadedNoImages': 'Markdown ZIP archive downloaded',
    'toast.imageExported': 'Long PNG image exported',
    'toast.imageClamped': 'Document is very tall; scaled to fit browser canvas limit',
    'toast.pdfReady': 'Print dialog opened — choose "Save as PDF"',
    'toast.close': 'Dismiss notification',
    'common.close': 'Close',
    'common.cancel': 'Cancel',
    'input.privacyNote': 'Parsed on this device only — never uploaded',
    'report.entry': 'Extraction looks wrong?',
    'report.errorLink': 'Report this problem',
    'report.title': 'Help us improve extraction for this site',
    'report.description':
      'Missing text, lost images, or broken formatting? Open a GitHub issue with the snapshot and we will tune the parser for this site.',
    'report.step1':
      'Click “Open GitHub issue”. The source URL, snapshot format, and browser info are pre-filled, and you can edit them before submitting.',
    'report.step2':
      'Compress the snapshot into a .zip and drag it into the issue. GitHub does not accept .mhtml or .webarchive files directly.',
    'report.step3': 'Briefly describe what is wrong. Screenshots help a lot.',
    'report.publicWarning':
      'GitHub issues are public. Snapshots saved while signed in may contain usernames, messages, orders, or other personal data. Do not upload those; the source URL alone is enough.',
    'report.submit': 'Open GitHub issue',
    'report.issueTitle': '[Snapshot Converter] Poor extraction on {host}',
    'report.unknownHost': 'unknown site',
    'report.urlMissing': '(not detected, please fill in)',
    'report.engine.hast': 'HamsterBase parser',
    'report.engine.readability': 'Generic extraction (Readability)',
    'report.engine.failed': 'Failed ({code})',
    'report.issueBody':
      '**Source URL**: {url}\n**Snapshot format**: {format}\n**Parser**: {engine}\n**Browser**: {browser}\n\n**What looks wrong?**\n<!-- e.g. missing text, lost images, broken code blocks, navigation or ads mixed in. Screenshots help a lot. -->\n\n\n**Snapshot file**\n<!-- Compress the snapshot into a .zip and drag it here. Issues are public, so do not upload snapshots that contain personal data. -->\n',
    'faq.title': 'FAQ',
    'faq.upload.q': 'Are my files uploaded to a server?',
    'faq.upload.a':
      'No. Parsing, conversion, and export all run in your browser. The page has no upload endpoint and never stores your files on a server. If a snapshot references external images, your browser loads them directly, just like visiting the original page.',
    'faq.formats.q': 'Which snapshot formats are supported, and how do I save one?',
    'faq.formats.a':
      '.html, .htm, .mhtml, .mht, and .webarchive. We recommend saving pages as .html with the SingleFile extension. You can also choose “Save as → Webpage, Single File” in Chrome or Edge to get .mhtml, or “Save As → Web Archive” in Safari to get .webarchive.',
    'faq.markdown.q': 'What does the Markdown output include?',
    'faq.markdown.a':
      'The title, author, publish date, and source URL when the page provides them, plus headings, lists, quotes, code blocks, tables, and images from the main content. Navigation bars, sidebars, and ads are removed. Use “Download .zip” to extract embedded images into a local assets/ folder with relative links—ideal for dropping straight into an Obsidian vault.',
    'faq.export.q': 'What is the difference between PNG and PDF export?',
    'faq.export.a':
      'PNG renders the whole article as one long image, handy for chat apps and social media; very long pages are scaled down to fit the browser canvas limit. PDF uses the browser print dialog: click “Export PDF”, then choose “Save as PDF”. Text in the PDF stays selectable and searchable.',
    'faq.quality.q': 'What if the extraction looks wrong?',
    'faq.quality.a':
      'After converting your own snapshot, click “{entry}” above the preview to open a GitHub issue with the source URL pre-filled. If the snapshot has no personal data, zip it and attach it, and we will improve the parser for that site.',
    'faq.account.q': 'Do I need an account or a paid plan?',
    'faq.account.a': 'No. Just open the page and start converting. No sign-up and no usage limits.',
    'faq.hamsterbase.q': 'How is this related to HamsterBase?',
    'faq.hamsterbase.a':
      'This tool runs on the HamsterBase web parsing engine. If you want to save web snapshots automatically, with offline full-text search and highlights, try the HamsterBase app.',
    'cta.text':
      'Want automatic web snapshots, offline full-text search, and highlights? Try HamsterBase',
    'cta.highlights': 'Cross-platform sync · One-time purchase · Local-first · E2E encrypted',
    'cta.link': 'https://hamsterbase.com/',
    'watermark.credit': 'Powered by HamsterBase',
  },
  'ja-JP': {
    'meta.title': 'Web スナップショット変換 — Markdown・画像・PDF',
    'meta.description':
      'HTML・MHTML・SingleFile・WebArchive のスナップショットをブラウザ上でローカル変換し、Markdown・長尺 PNG・PDF として出力します。',
    'brand.name': 'Web スナップショット変換',
    'brand.tagline': 'HTML スナップショット → Markdown・画像・PDF',
    'brand.github': 'オープンソース',
    'brand.localBadge': '100% ブラウザ内処理',
    'toolbar.view.reader': 'リーダー表示',
    'toolbar.view.original': '元のスナップショット',
    'toolbar.view.markdown': 'Markdown',
    'toolbar.copyMarkdown': 'Markdown をコピー',
    'toolbar.downloadMarkdown': '.md を保存',
    'toolbar.downloadZip': '.zip を保存',
    'toolbar.downloadZipTooltip':
      'Markdown とローカル画像（assets/）を相対パスで ZIP にまとめて保存',
    'toolbar.exportImage': 'PNG を出力',
    'toolbar.exportPdf': 'PDF を出力',
    'toolbar.themeLight': 'ライト',
    'toolbar.themeDark': 'ダーク',
    'toolbar.language': '言語',
    'input.title': 'スナップショット入力',
    'input.dropTitle': 'Web スナップショットをここにドロップ',
    'input.dropHint':
      '.html / .htm / .mhtml / .mht / .webarchive に対応（SingleFile・Chrome・Safari）',
    'input.chooseFile': 'ファイルを選択',
    'input.samplesTitle': 'サンプルで試す',
    'input.sample.xThread': 'X 投稿・返信スレッド',
    'input.sample.xThreadDesc': 'X / Twitter 形式のサンプルスナップショット（画像・返信付き）',
    'input.sample.reddit': 'Reddit ディスカッション',
    'input.sample.redditDesc': 'Reddit 形式のサンプルスナップショット（本文・コメント付き）',
    'input.sample.xArticle': 'X 長文記事',
    'input.sample.xArticleDesc': 'X Article 形式のサンプルスナップショット（見出し画像付き）',
    'input.exportOptions': '組版・出力設定',
    'input.paperTheme': '用紙テーマ',
    'input.paper.paper': 'ホワイト',
    'input.paper.quiet': 'グレー',
    'input.paper.sepia': 'セピア',
    'input.paper.green': 'グリーン',
    'input.paper.night': 'ナイト',
    'input.exportWidth': '画像幅',
    'input.watermark': 'PNG / PDF のフッターに HamsterBase クレジットを表示',
    'input.frontmatter': 'Markdown に YAML Frontmatter を含める',
    'status.parsing': 'スナップショットを解析中…',
    'status.fileLoaded': 'ファイル：{name}',
    'empty.title': 'スナップショットを読み込んで Markdown・PNG・PDF へ変換',
    'empty.description':
      'すべての処理はブラウザ内で完結し、サーバーへのアップロードは行われません。SingleFile・MHTML・WebArchive に対応しています。',
    'empty.action': 'サンプルを読み込む',
    'error.unsupportedFile': '未対応の形式です。.html / .mhtml / .webarchive を選択してください。',
    'error.emptyContent': 'スナップショットから本文を抽出できませんでした。',
    'error.parseFailed': '解析に失敗しました：{reason}',
    'error.zipExportFailed': 'ZIP 出力に失敗しました：{reason}',
    'error.imageExportFailed': 'PNG 出力に失敗しました：{reason}',
    'error.pdfExportFailed': '印刷ビューを開けませんでした。ブラウザの設定を確認してください。',
    'toast.copied': 'Markdown をコピーしました',
    'toast.markdownDownloaded': 'Markdown ファイルを保存しました',
    'toast.zipDownloaded': 'ZIP を保存しました（ローカル画像 {count} 件）',
    'toast.zipDownloadedOne': 'ZIP を保存しました（ローカル画像 1 件）',
    'toast.zipDownloadedNoImages': 'Markdown ZIP を保存しました',
    'toast.imageExported': 'PNG 画像を出力しました',
    'toast.imageClamped': 'ページが非常に長いため、キャンバス上限に合わせて縮小出力しました',
    'toast.pdfReady': '印刷ダイアログを開きました。「PDF として保存」を選択してください',
    'toast.close': '通知を閉じる',
    'common.close': '閉じる',
    'common.cancel': 'キャンセル',
    'input.privacyNote': 'このデバイス上でのみ解析され、アップロードされません',
    'report.entry': '抽出結果がおかしい？',
    'report.errorLink': 'この問題を報告',
    'report.title': 'このサイトの抽出精度の改善にご協力ください',
    'report.description':
      '本文の欠落、画像の消失、レイアウト崩れはありませんか？スナップショットを添えて GitHub に issue を作成していただければ、このサイト向けに解析ルールを改善します。',
    'report.step1':
      '「GitHub で報告」をクリックします。元の URL、スナップショット形式、ブラウザ情報は入力済みで、送信前に編集できます。',
    'report.step2':
      'スナップショットを .zip に圧縮し、issue の入力欄にドラッグします。GitHub は .mhtml や .webarchive を直接アップロードできません。',
    'report.step3':
      'どこがおかしいかを簡単に書いてください。スクリーンショットがあると助かります。',
    'report.publicWarning':
      'GitHub の issue は公開されます。ログイン中に保存したスナップショットには、ユーザー名・メッセージ・注文履歴などの個人情報が含まれる場合があります。その場合はアップロードせず、元の URL だけを記載してください。',
    'report.submit': 'GitHub で報告',
    'report.issueTitle': '[Snapshot Converter] {host} の抽出結果が不十分',
    'report.unknownHost': '不明なサイト',
    'report.urlMissing': '（検出できませんでした。手動で入力してください）',
    'report.engine.hast': 'HamsterBase パーサー',
    'report.engine.readability': '汎用抽出（Readability）',
    'report.engine.failed': '解析失敗（{code}）',
    'report.issueBody':
      '**元の URL**：{url}\n**スナップショット形式**：{format}\n**解析方法**：{engine}\n**ブラウザ**：{browser}\n\n**どこがおかしいですか？**\n<!-- 例：本文の欠落、画像の消失、コードブロックの崩れ、ナビゲーションや広告の混入など。スクリーンショットがあると助かります。 -->\n\n\n**スナップショット**\n<!-- スナップショットを .zip に圧縮してここにドラッグしてください。issue は公開されるため、個人情報を含むスナップショットはアップロードしないでください。 -->\n',
    'faq.title': 'よくある質問',
    'faq.upload.q': 'ファイルはサーバーにアップロードされますか？',
    'faq.upload.a':
      'いいえ。解析・変換・出力はすべてブラウザ内で行われます。アップロード用のエンドポイントはなく、サーバーにファイルを保存することもありません。スナップショットが外部画像を参照している場合は、元のページを開くときと同じように、ブラウザがその画像を直接読み込みます。',
    'faq.formats.q': '対応しているスナップショット形式と保存方法は？',
    'faq.formats.a':
      '.html・.htm・.mhtml・.mht・.webarchive に対応しています。SingleFile 拡張機能で .html として保存するのがおすすめです。Chrome や Edge では「名前を付けて保存」で 1 つのファイルにまとめた MHTML 形式を選ぶと .mhtml、Safari では「別名で保存」で Web アーカイブを選ぶと .webarchive として保存できます。',
    'faq.markdown.q': '出力される Markdown には何が含まれますか？',
    'faq.markdown.a':
      'ページに含まれていれば、タイトル・著者・公開日・元の URL を保持し、本文の見出し構造・リスト・引用・コードブロック・表・画像も変換します。ナビゲーション・サイドバー・広告などは取り除かれます。「.zip を保存」を使うと、スナップショット内の埋め込み画像を assets/ フォルダに抽出し相対パスでリンクするため、Obsidian などのローカルノートにもそのまま取り込めます。',
    'faq.export.q': 'PNG と PDF の違いは？',
    'faq.export.a':
      'PNG は記事全体を 1 枚の縦長画像として出力するので、チャットや SNS での共有に便利です。非常に長いページはブラウザのキャンバス上限に合わせて縮小されます。PDF はブラウザの印刷機能で作成します。「PDF を出力」をクリックし、印刷ダイアログで「PDF として保存」を選んでください。PDF 内のテキストは選択・検索できます。',
    'faq.quality.q': '抽出結果がおかしい場合は？',
    'faq.quality.a':
      '自分のスナップショットを変換すると、プレビュー上部に「{entry}」ボタンが表示されます。クリックすると、元の URL などが入力済みの状態で GitHub に issue を作成できます。個人情報を含まないスナップショットであれば、.zip に圧縮して添付していただくと、そのサイト向けに解析ルールを改善します。',
    'faq.account.q': 'アカウント登録や料金は必要ですか？',
    'faq.account.a': '不要です。ページを開くだけですぐに使え、登録も利用回数の制限もありません。',
    'faq.hamsterbase.q': 'HamsterBase との関係は？',
    'faq.hamsterbase.a':
      'このツールは HamsterBase の Web 解析エンジンで動いています。Web スナップショットの自動保存、オフライン全文検索、ハイライト注釈を使いたい場合は、HamsterBase アプリをお試しください。',
    'cta.text':
      'Web スナップショットの自動保存、オフライン全文検索、ハイライト注釈を使いますか？HamsterBase を試す',
    'cta.highlights': '全プラットフォーム同期 · 買い切り · ローカルファースト · E2E 暗号化',
    'cta.link': 'https://hamsterbase.com/',
    'watermark.credit': 'Powered by HamsterBase',
  },
  'de-DE': {
    'meta.title': 'Web-Snapshot-Konverter — Markdown, Bild & PDF',
    'meta.description':
      'Konvertiere HTML-, MHTML-, SingleFile- und WebArchive-Snapshots direkt im Browser in sauberes Markdown, lange PNG-Bilder und druckbare PDFs.',
    'brand.name': 'Web-Snapshot-Konverter',
    'brand.tagline': 'HTML-Snapshot zu Markdown · Bild · PDF',
    'brand.github': 'Open Source',
    'brand.localBadge': '100 % lokal im Browser',
    'toolbar.view.reader': 'Lesemodus',
    'toolbar.view.original': 'Original',
    'toolbar.view.markdown': 'Markdown',
    'toolbar.copyMarkdown': 'Markdown kopieren',
    'toolbar.downloadMarkdown': '.md laden',
    'toolbar.downloadZip': '.zip laden',
    'toolbar.downloadZipTooltip':
      'Markdown mit lokalen Bildern im Ordner assets/ und relativen Links als ZIP exportieren',
    'toolbar.exportImage': 'PNG exportieren',
    'toolbar.exportPdf': 'PDF exportieren',
    'toolbar.themeLight': 'Hell',
    'toolbar.themeDark': 'Dunkel',
    'toolbar.language': 'Sprache',
    'input.title': 'Snapshot-Eingabe',
    'input.dropTitle': 'Web-Snapshot hier ablegen',
    'input.dropHint':
      'Unterstützt .html / .htm / .mhtml / .mht / .webarchive (SingleFile, Chrome, Safari)',
    'input.chooseFile': 'Datei wählen',
    'input.samplesTitle': 'Beispiele testen',
    'input.sample.xThread': 'X-Beitrag & Antworten',
    'input.sample.xThreadDesc': 'Beispiel-Snapshot im X-/Twitter-Format mit Bild und Antworten',
    'input.sample.reddit': 'Reddit-Diskussion',
    'input.sample.redditDesc': 'Beispiel-Snapshot im Reddit-Format mit verschachtelten Kommentaren',
    'input.sample.xArticle': 'X-Langartikel',
    'input.sample.xArticleDesc':
      'Beispiel-Snapshot im X-Article-Format mit Titelbild und Abschnitten',
    'input.exportOptions': 'Typografie & Export',
    'input.paperTheme': 'Papierthema',
    'input.paper.paper': 'Papier',
    'input.paper.quiet': 'Ruhig',
    'input.paper.sepia': 'Sepia',
    'input.paper.green': 'Grün',
    'input.paper.night': 'Nacht',
    'input.exportWidth': 'Bildbreite',
    'input.watermark': 'HamsterBase-Fußzeile in PNG / PDF anzeigen',
    'input.frontmatter': 'YAML-Frontmatter im Markdown einfügen',
    'status.parsing': 'Snapshot wird analysiert…',
    'status.fileLoaded': 'Datei: {name}',
    'empty.title': 'Snapshot ablegen und als Markdown, PNG oder PDF exportieren',
    'empty.description':
      'Alles läuft lokal im Browser – kein Upload, kein Server. Unterstützt SingleFile, Chrome MHTML und Safari WebArchive.',
    'empty.action': 'Beispiel laden',
    'error.unsupportedFile':
      'Nicht unterstütztes Format. Bitte .html, .mhtml oder .webarchive wählen.',
    'error.emptyContent': 'Aus diesem Snapshot konnte kein lesbarer Inhalt extrahiert werden.',
    'error.parseFailed': 'Analyse fehlgeschlagen: {reason}',
    'error.zipExportFailed': 'ZIP-Export fehlgeschlagen: {reason}',
    'error.imageExportFailed': 'PNG-Export fehlgeschlagen: {reason}',
    'error.pdfExportFailed': 'Druckansicht konnte nicht geöffnet werden.',
    'toast.copied': 'Markdown in die Zwischenablage kopiert',
    'toast.markdownDownloaded': 'Markdown-Datei heruntergeladen',
    'toast.zipDownloaded': 'ZIP heruntergeladen ({count} lokale Bilder)',
    'toast.zipDownloadedOne': 'ZIP heruntergeladen (1 lokales Bild)',
    'toast.zipDownloadedNoImages': 'Markdown-ZIP-Archiv heruntergeladen',
    'toast.imageExported': 'PNG-Bild exportiert',
    'toast.imageClamped': 'Sehr langes Dokument – auf Browser-Canvas-Limit skaliert',
    'toast.pdfReady': 'Druckdialog geöffnet – „Als PDF sichern“ wählen',
    'toast.close': 'Hinweis schließen',
    'common.close': 'Schließen',
    'common.cancel': 'Abbrechen',
    'input.privacyNote': 'Wird nur auf diesem Gerät analysiert – kein Upload',
    'report.entry': 'Ergebnis fehlerhaft?',
    'report.errorLink': 'Problem melden',
    'report.title': 'Hilf uns, die Extraktion für diese Website zu verbessern',
    'report.description':
      'Fehlender Text, verlorene Bilder oder kaputte Formatierung? Erstelle ein GitHub-Issue mit dem Snapshot, und wir passen den Parser für diese Website an.',
    'report.step1':
      'Klicke auf „GitHub-Issue öffnen“. Quell-URL, Snapshot-Format und Browser-Infos sind bereits ausgefüllt und lassen sich vor dem Absenden ändern.',
    'report.step2':
      'Packe den Snapshot in eine .zip-Datei und ziehe sie in das Issue. GitHub akzeptiert .mhtml- und .webarchive-Dateien nicht direkt.',
    'report.step3': 'Beschreibe kurz, was nicht stimmt. Screenshots helfen sehr.',
    'report.publicWarning':
      'GitHub-Issues sind öffentlich. Snapshots, die im angemeldeten Zustand gespeichert wurden, können Benutzernamen, Nachrichten, Bestellungen oder andere persönliche Daten enthalten. Lade solche Snapshots nicht hoch – die Quell-URL reicht.',
    'report.submit': 'GitHub-Issue öffnen',
    'report.issueTitle': '[Snapshot Converter] Schlechte Extraktion auf {host}',
    'report.unknownHost': 'unbekannter Website',
    'report.urlMissing': '(nicht erkannt, bitte ergänzen)',
    'report.engine.hast': 'HamsterBase-Parser',
    'report.engine.readability': 'Generische Extraktion (Readability)',
    'report.engine.failed': 'Fehlgeschlagen ({code})',
    'report.issueBody':
      '**Quell-URL**: {url}\n**Snapshot-Format**: {format}\n**Parser**: {engine}\n**Browser**: {browser}\n\n**Was stimmt nicht?**\n<!-- z. B. fehlender Text, verlorene Bilder, kaputte Codeblöcke, Navigation oder Werbung im Inhalt. Screenshots helfen sehr. -->\n\n\n**Snapshot-Datei**\n<!-- Packe den Snapshot in eine .zip-Datei und ziehe sie hierher. Issues sind öffentlich – lade keine Snapshots mit persönlichen Daten hoch. -->\n',
    'faq.title': 'Häufige Fragen',
    'faq.upload.q': 'Werden meine Dateien auf einen Server hochgeladen?',
    'faq.upload.a':
      'Nein. Analyse, Konvertierung und Export laufen vollständig in deinem Browser. Die Seite hat keinen Upload-Endpunkt und speichert deine Dateien nie auf einem Server. Verweist ein Snapshot auf externe Bilder, lädt dein Browser diese direkt – genau wie beim Öffnen der Originalseite.',
    'faq.formats.q': 'Welche Snapshot-Formate werden unterstützt, und wie speichere ich einen?',
    'faq.formats.a':
      '.html, .htm, .mhtml, .mht und .webarchive. Am besten speicherst du Seiten mit der Erweiterung SingleFile als .html. Alternativ wählst du in Chrome oder Edge unter „Speichern unter“ das MHTML-Format (eine Datei) für eine .mhtml-Datei oder in Safari unter „Sichern unter“ das Webarchiv für eine .webarchive-Datei.',
    'faq.markdown.q': 'Was enthält die Markdown-Ausgabe?',
    'faq.markdown.a':
      'Titel, Autor, Veröffentlichungsdatum und Quell-URL, sofern die Seite sie enthält, dazu Überschriften, Listen, Zitate, Codeblöcke, Tabellen und Bilder aus dem Hauptinhalt. Navigation, Seitenleisten und Werbung werden entfernt. Mit „.zip laden“ werden eingebettete Bilder in einen lokalen Ordner assets/ mit relativen Links extrahiert – ideal für Obsidian-Vaults.',
    'faq.export.q': 'Was ist der Unterschied zwischen PNG- und PDF-Export?',
    'faq.export.a':
      'PNG rendert den gesamten Artikel als ein langes Bild – praktisch für Messenger und soziale Netzwerke. Sehr lange Seiten werden auf das Canvas-Limit des Browsers verkleinert. PDF nutzt den Druckdialog des Browsers: Klicke auf „PDF exportieren“ und wähle „Als PDF sichern“. Der Text im PDF bleibt markier- und durchsuchbar.',
    'faq.quality.q': 'Was tun, wenn das Ergebnis fehlerhaft ist?',
    'faq.quality.a':
      'Nachdem du deinen eigenen Snapshot konvertiert hast, erscheint über der Vorschau die Schaltfläche „{entry}“. Damit erstellst du ein GitHub-Issue, in dem die Quell-URL bereits ausgefüllt ist. Enthält der Snapshot keine persönlichen Daten, packe ihn in eine .zip-Datei und hänge ihn an – dann verbessern wir den Parser für diese Website.',
    'faq.account.q': 'Brauche ich ein Konto oder ein Abo?',
    'faq.account.a': 'Nein. Seite öffnen und loslegen – ohne Registrierung und ohne Nutzungslimit.',
    'faq.hamsterbase.q': 'Was hat das mit HamsterBase zu tun?',
    'faq.hamsterbase.a':
      'Dieses Tool nutzt die Web-Parsing-Engine von HamsterBase. Wenn du Web-Snapshots automatisch speichern, offline im Volltext durchsuchen und markieren möchtest, probiere die HamsterBase-App aus.',
    'cta.text':
      'Automatische Web-Snapshots, Offline-Volltextsuche und Markierungen? Probiere HamsterBase',
    'cta.highlights': 'Plattformübergreifend · Einmalkauf · Local-first · E2E-verschlüsselt',
    'cta.link': 'https://hamsterbase.com/',
    'watermark.credit': 'Powered by HamsterBase',
  },
} as const;

export type MessageKey = keyof (typeof messages)['en-US'];

export const SITE_ORIGIN = 'https://snapshot.hamsterbase.com';

export interface LocaleSeoMeta {
  readonly path: string;
  readonly htmlLang: string;
  readonly hreflang: string;
  readonly ogLocale: string;
}

export const LOCALE_SEO: Readonly<Record<SupportedLocale, LocaleSeoMeta>> = {
  'en-US': { path: '/', htmlLang: 'en', hreflang: 'en', ogLocale: 'en_US' },
  'zh-CN': { path: '/zh/', htmlLang: 'zh-CN', hreflang: 'zh-CN', ogLocale: 'zh_CN' },
  'ja-JP': { path: '/ja/', htmlLang: 'ja', hreflang: 'ja', ogLocale: 'ja_JP' },
  'de-DE': { path: '/de/', htmlLang: 'de', hreflang: 'de', ogLocale: 'de_DE' },
};

export function pathForLocale(locale: SupportedLocale): string {
  return LOCALE_SEO[locale].path;
}

export function urlForLocale(locale: SupportedLocale): string {
  return `${SITE_ORIGIN}${LOCALE_SEO[locale].path}`;
}

export function localeFromPathname(pathname: string): SupportedLocale | undefined {
  const firstSegment = pathname.replace(/^\/+/, '').split('/')[0]?.toLowerCase();
  if (firstSegment === 'zh') return 'zh-CN';
  if (firstSegment === 'ja') return 'ja-JP';
  if (firstSegment === 'de') return 'de-DE';
  return undefined;
}

export function resolveLocale(raw?: string | null): SupportedLocale {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized.startsWith('zh')) return 'zh-CN';
  if (normalized.startsWith('ja')) return 'ja-JP';
  if (normalized.startsWith('de')) return 'de-DE';
  if (normalized.startsWith('en')) return 'en-US';
  return 'en-US';
}

export function detectInitialLocale(): SupportedLocale {
  if (typeof window === 'undefined') return 'en-US';
  const fromPath = localeFromPathname(window.location.pathname);
  if (fromPath) return fromPath;
  const queryLang = new URLSearchParams(window.location.search).get('lang');
  if (queryLang) return resolveLocale(queryLang);
  // 根路径 `/` 始终默认呈现英文，与静态预渲染 HTML 一致，不做基于浏览器语言的强制跳转。
  return 'en-US';
}

export function formatMessage(
  locale: SupportedLocale,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const template: string = messages[locale][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, token: string) =>
    String(params[token] ?? `{${token}}`),
  );
}
