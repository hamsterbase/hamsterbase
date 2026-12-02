import { getCurrentLocale } from '@/base/locales/common/locale';
import type { WebpageService } from '@/services/webpage/common/webpageService';

interface DemoArticleSeed {
  readonly fileName: string;
  readonly title: string;
  readonly url: string;
  readonly html: string;
  readonly tags: readonly string[];
  readonly isFavorite?: boolean;
  readonly isRead?: boolean;
}

const ZH_ARTICLES: readonly DemoArticleSeed[] = [
  {
    fileName: 'why-subtraction-matters.html',
    title: '为什么好的阅读工具应当主动做减法',
    url: 'https://notes.example.com/subtraction-in-reading-tools',
    tags: ['设计笔记', '离线阅读'],
    isFavorite: true,
    isRead: true,
    html: `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta property="og:url" content="https://notes.example.com/subtraction-in-reading-tools">
    <meta name="author" content="周砚">
    <title>为什么好的阅读工具应当主动做减法</title>
  </head>
  <body>
    <article>
      <h1>为什么好的阅读工具应当主动做减法</h1>
      <p>人们收藏网页时往往出于焦虑，而真正打开手机阅读时，需要的是一份安静、短小、没有干扰的队列。</p>
      <h2>把采集和阅读拆开</h2>
      <p>桌面浏览器擅长批量剪藏、归档整理与编写复杂规则；移动端最自然的角色，是在通勤、睡前和碎片时间里把攒下来的文章一篇篇读完。</p>
      <p>当手机端不再堆满文件上传和管理表单，每一寸屏幕都能真正留给文字与思考。</p>
    </article>
  </body>
</html>`,
  },
  {
    fileName: 'mobile-triage-ergonomics.html',
    title: '移动端稍后读产品的单手交互与信息密度',
    url: 'https://design.example.com/mobile-read-later-ergonomics',
    tags: ['设计笔记'],
    html: `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta property="og:url" content="https://design.example.com/mobile-read-later-ergonomics">
    <meta name="author" content="沈青">
    <title>移动端稍后读产品的单手交互与信息密度</title>
  </head>
  <body>
    <article>
      <h1>移动端稍后读产品的单手交互与信息密度</h1>
      <p>在 6 英寸左右的手机屏幕上，读者决定要不要点开一篇文章，只需要看清三件事：来源域名、标题本身，以及它属于哪个主题标签。</p>
      <h2>拇指热区与底部操作</h2>
      <p>将高频的已读与收藏收进底部悬浮操作栏，可以显著减少视线跳跃，让清扫待读队列变成一种轻快的节奏。</p>
      <blockquote><p>好的移动阅读界面在滚动时几乎感觉不到工具的存在。</p></blockquote>
      <p>同时，对删除这类不可逆操作保留二次确认与撤销，可以让单手快速整理更加放心，不必担心误触丢失重要内容。</p>
    </article>
  </body>
</html>`,
  },
  {
    fileName: 'e2ee-archive-protocol.html',
    title: '深入理解端到端加密网页归档协议设计',
    url: 'https://engineering.example.com/e2ee-archive-protocol',
    tags: ['架构设计', '安全隐私'],
    html: `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta property="og:url" content="https://engineering.example.com/e2ee-archive-protocol">
    <meta name="author" content="陈默">
    <title>深入理解端到端加密网页归档协议设计</title>
  </head>
  <body>
    <article>
      <h1>深入理解端到端加密网页归档协议设计</h1>
      <p>当网页快照、标签与批注全部保存在用户自己的对象存储中时，协议层需要同时解决多端并发编辑与大体积二进制去重两个问题。</p>
      <h2>目录摘要与正文分离</h2>
      <p>将轻量目录摘要与大块网页正文分开同步，移动端打开时只需毫秒级拉取目录列表，真正点开某篇文章时再按需下载并缓存正文快照。</p>
      <p>基于内容哈希的不可变分块不仅降低了重复存储成本，也让离线恢复与弱网重试保持完全幂等。</p>
    </article>
  </body>
</html>`,
  },
  {
    fileName: 'local-first-reader-typography.html',
    title: '本地优先阅读器的排版与离线归档实践',
    url: 'https://archive.example.com/local-first-reader',
    tags: ['离线阅读', '架构设计'],
    isFavorite: true,
    html: `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta property="og:url" content="https://archive.example.com/local-first-reader">
    <meta name="author" content="林川">
    <title>本地优先阅读器的排版与离线归档实践</title>
  </head>
  <body>
    <article>
      <h1>本地优先阅读器的排版与离线归档实践</h1>
      <p>优秀的离线阅读器不仅需要完整保存原始网页快照，还应当在手机上默认提供干净、稳定、专注正文内容的阅读视图，让长文浏览在纸白、暖纸与深色主题下都保持清晰舒适的对比度。</p>
      <h2>正文提取与版式控制</h2>
      <p>从复杂网页中抽取标题、作者、小节标题、段落与引用块时，需要剔除导航栏、悬浮广告与无关侧栏，同时保持原文的语义层级，避免阅读节奏被打断。</p>
      <blockquote><p>把主副本留给读者自己的设备，阅读体验就不必受制于网络波动与原站变更。</p></blockquote>
      <p>在移动小屏环境下，将正文留白控制在舒适范围并配合柔和的行距，可以明显降低长时间阅读带来的视觉疲劳，同时让划词批注与高亮定位始终准确。</p>
      <h2>读完之后的整理</h2>
      <p>读完一篇文章后，顺手将其标为已读，待读列表便始终只保留真正还没读的内容，碎片化的十分钟也能读得更专注。</p>
      <p>配合端到端加密同步，你在通勤路上划下的高亮与写下的想法，回到电脑前便已静静出现在桌面资料库中。</p>
    </article>
  </body>
</html>`,
  },
];

const EN_ARTICLES: readonly DemoArticleSeed[] = [
  {
    fileName: 'why-subtraction-matters.html',
    title: 'Why Great Reading Apps Practice Deliberate Subtraction',
    url: 'https://notes.example.com/subtraction-in-reading-tools',
    tags: ['Design', 'Offline Reading'],
    isFavorite: true,
    isRead: true,
    html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta property="og:url" content="https://notes.example.com/subtraction-in-reading-tools">
    <meta name="author" content="Clara Lin">
    <title>Why Great Reading Apps Practice Deliberate Subtraction</title>
  </head>
  <body>
    <article>
      <h1>Why Great Reading Apps Practice Deliberate Subtraction</h1>
      <p>We save webpages out of curiosity, but when we pick up our phone to read, what we really want is a calm, focused queue free of file-management clutter.</p>
      <h2>Separate Capture from Reading</h2>
      <p>Desktop browsers excel at bulk clipping, archiving, and crafting filter rules. Mobile shines during commutes and quiet evenings—turning saved links into finished articles.</p>
      <p>Removing awkward upload forms leaves every pixel dedicated to typography, highlights, and clear thinking.</p>
    </article>
  </body>
</html>`,
  },
  {
    fileName: 'mobile-triage-ergonomics.html',
    title: 'One-Handed Triage and Visual Density in Mobile Readers',
    url: 'https://design.example.com/mobile-read-later-ergonomics',
    tags: ['Design'],
    html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta property="og:url" content="https://design.example.com/mobile-read-later-ergonomics">
    <meta name="author" content="Maya Chen">
    <title>One-Handed Triage and Visual Density in Mobile Readers</title>
  </head>
  <body>
    <article>
      <h1>One-Handed Triage and Visual Density in Mobile Readers</h1>
      <p>On a six-inch screen, deciding whether to open an article takes only three signals: the source domain, a clear headline, and its topic labels.</p>
      <h2>Thumb Reach and Bottom Controls</h2>
      <p>Tucking read and star actions into floating bottom controls keeps eyes steady and turns inbox triage into an effortless rhythm.</p>
      <blockquote><p>The best mobile reading interface disappears the moment you start scrolling.</p></blockquote>
      <p>Asking for confirmation before irreversible actions like delete keeps one-handed cleanup confident and reversible.</p>
    </article>
  </body>
</html>`,
  },
  {
    fileName: 'e2ee-archive-protocol.html',
    title: 'Designing an End-to-End Encrypted Web Archive Protocol',
    url: 'https://engineering.example.com/e2ee-archive-protocol',
    tags: ['Architecture', 'Privacy'],
    html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta property="og:url" content="https://engineering.example.com/e2ee-archive-protocol">
    <meta name="author" content="Devon Wu">
    <title>Designing an End-to-End Encrypted Web Archive Protocol</title>
  </head>
  <body>
    <article>
      <h1>Designing an End-to-End Encrypted Web Archive Protocol</h1>
      <p>When snapshots, labels, and highlights live in user-owned object storage, the sync protocol must handle both concurrent edits and large immutable assets.</p>
      <h2>Separating Catalogs from Snapshots</h2>
      <p>Syncing lightweight catalog summaries separately from heavy HTML payloads lets mobile open the reading queue instantly and fetch article bodies on demand.</p>
      <p>Content-addressed encrypted chunks deduplicate snapshots naturally and make offline retries idempotent.</p>
    </article>
  </body>
</html>`,
  },
  {
    fileName: 'local-first-reader-typography.html',
    title: 'Typography and Offline Archiving for Local-First Readers',
    url: 'https://archive.example.com/local-first-reader',
    tags: ['Offline Reading', 'Architecture'],
    isFavorite: true,
    html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta property="og:url" content="https://archive.example.com/local-first-reader">
    <meta name="author" content="Evan Zhou">
    <title>Typography and Offline Archiving for Local-First Readers</title>
  </head>
  <body>
    <article>
      <h1>Typography and Offline Archiving for Local-First Readers</h1>
      <p>A dependable offline reader does more than archive raw webpages—it opens straight into clean, legible mobile typography across light, sepia, and dark themes.</p>
      <h2>Clean Extraction and Reading Rhythm</h2>
      <p>Stripping navigation bars, banners, and sidebars while preserving headings, quotes, and semantic structure keeps long-form reading effortless on small screens.</p>
      <blockquote><p>Keeping the primary copy on your own device frees reading from flaky networks and link rot.</p></blockquote>
      <p>Generous margins and relaxed line height reduce eye fatigue while keeping text highlights anchored accurately.</p>
      <h2>Tidying Up After Reading</h2>
      <p>Marking an article read once you finish keeps the inbox limited to what you have genuinely not read yet, so ten spare minutes stay focused.</p>
      <p>With end-to-end encrypted sync, every highlight and note captured on your phone is ready when you return to your desktop library.</p>
    </article>
  </body>
</html>`,
  },
];

/** 移动端体验模式初始化内置示例文章与标签，开箱即可体验完整阅读流程。 */
export async function seedMobileExperienceLibrary(webpageService: WebpageService): Promise<void> {
  if (webpageService.getState().items.length > 0) return;

  const english = getCurrentLocale() === 'en-US';
  const articles = english ? EN_ARTICLES : ZH_ARTICLES;

  const inputs = articles.map((article) => ({
    file: new File([article.html], article.fileName, { type: 'text/html' }),
    title: article.title,
    url: article.url,
  }));

  const imported = await webpageService.importFiles(inputs);

  for (let index = 0; index < articles.length; index += 1) {
    const seed = articles[index]!;
    const result = imported[index];
    const webpageId = result?.webpageId;
    if (!webpageId) continue;

    await webpageService.select(webpageId);
    for (const tag of seed.tags) {
      await webpageService.addTag(tag);
    }
    if (seed.isFavorite) {
      await webpageService.updateFavorite(true, webpageId);
    }
    if (seed.isRead) {
      await webpageService.updateReadState(true, webpageId);
    }
  }

  await webpageService.select(undefined);
}
