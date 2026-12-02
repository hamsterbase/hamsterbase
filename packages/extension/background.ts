import { normalizeClipUrl } from '@/core/clipUrl';
import {
  getChromeApi,
  type ChromeExtensionApi,
  type ChromeTab,
} from '@/platform/chrome-extension/common/chromeApi';
import { pruneExpiredClips, savePendingClip } from '@/platform/chrome-extension/common/clipStore';
import {
  EXTENSION_SAVED_URLS_KEY,
  isSavedUrlsIndex,
  type ExtensionRuntimeMessage,
  type ImportPendingClipResponse,
  type RecaptureTabResponse,
} from '@/platform/chrome-extension/common/extensionClipStorage';

const MENU_OPEN_READER = 'hamsterbase-open-reader';
const MENU_QUICK_SAVE = 'hamsterbase-quick-save';
const MENU_OPEN_LIBRARY = 'hamsterbase-open-library';
const COMMAND_QUICK_SAVE = 'quick-save-snapshot';

const BADGE_SAVED_COLOR = '#587c0c';
const BADGE_CAPTURING_COLOR = '#6264d9';

async function loadSavedUrlMap(): Promise<Record<string, string>> {
  const chrome = getChromeApi();
  if (!chrome) return {};
  const result = await chrome.storage.local.get(EXTENSION_SAVED_URLS_KEY);
  const raw = result[EXTENSION_SAVED_URLS_KEY];
  return isSavedUrlsIndex(raw) ? raw.urls : {};
}

async function updateTabBadge(tab: ChromeTab, savedUrls?: Record<string, string>): Promise<void> {
  const chrome = getChromeApi();
  if (!chrome || tab.id === undefined) return;
  const normalized = tab.url ? normalizeClipUrl(tab.url) : undefined;
  if (!normalized) {
    await chrome.action.setBadgeText({ tabId: tab.id, text: '' }).catch(() => undefined);
    await chrome.action
      .setTitle({ tabId: tab.id, title: 'HamsterBase — 打开加密资料库' })
      .catch(() => undefined);
    return;
  }
  const map = savedUrls ?? (await loadSavedUrlMap());
  const saved = Boolean(map[normalized]);
  await chrome.action
    .setBadgeText({ tabId: tab.id, text: saved ? '✓' : '' })
    .catch(() => undefined);
  if (saved) {
    await chrome.action
      .setBadgeBackgroundColor({ tabId: tab.id, color: BADGE_SAVED_COLOR })
      .catch(() => undefined);
  }
  await chrome.action
    .setTitle({
      tabId: tab.id,
      title: saved
        ? 'HamsterBase · 已保存到资料库（点击进入阅读模式）'
        : 'HamsterBase · 点击进入阅读模式并保存',
    })
    .catch(() => undefined);
}

async function refreshAllActiveTabBadges(): Promise<void> {
  const chrome = getChromeApi();
  if (!chrome) return;
  const [savedUrls, tabs] = await Promise.all([loadSavedUrlMap(), chrome.tabs.query({})]);
  await Promise.all(tabs.map((tab) => updateTabBadge(tab, savedUrls)));
}

async function readTabMhtml(chrome: ChromeExtensionApi, tabId: number): Promise<ArrayBuffer> {
  const snapshot = await chrome.pageCapture.saveAsMHTML({ tabId });
  if (!snapshot?.size) throw new Error('Empty MHTML snapshot returned by Chrome');
  return snapshot.arrayBuffer();
}

async function captureTabMhtml(tab: ChromeTab): Promise<string> {
  const chrome = getChromeApi();
  if (!chrome || tab.id === undefined || !tab.url) {
    throw new Error('Current tab cannot be captured');
  }
  const normalizedUrl = normalizeClipUrl(tab.url);
  if (!normalizedUrl) {
    throw new Error('Only HTTP(S) webpages can be captured');
  }

  await chrome.action.setBadgeText({ tabId: tab.id, text: '…' }).catch(() => undefined);
  await chrome.action
    .setBadgeBackgroundColor({ tabId: tab.id, color: BADGE_CAPTURING_COLOR })
    .catch(() => undefined);

  try {
    let bytes: ArrayBuffer;
    try {
      bytes = await readTabMhtml(chrome, tab.id);
    } catch (error) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      if ((await chrome.tabs.get(tab.id)).url !== tab.url) throw error;
      bytes = await readTabMhtml(chrome, tab.id);
    }
    const clipId = crypto.randomUUID();
    await savePendingClip({
      id: clipId,
      url: tab.url,
      normalizedUrl,
      title: tab.title?.trim() || tab.url,
      tabId: tab.id,
      capturedAt: Date.now(),
      mhtml: bytes,
    });
    void pruneExpiredClips().catch(() => undefined);
    return clipId;
  } finally {
    await updateTabBadge(tab).catch(() => undefined);
  }
}

async function openExtensionTab(hashPath: string, openerTab?: ChromeTab): Promise<void> {
  const chrome = getChromeApi();
  if (!chrome) return;
  const url = `${chrome.runtime.getURL('index.html')}#${hashPath}`;
  await chrome.tabs.create({
    url,
    index: openerTab ? openerTab.index + 1 : undefined,
    active: true,
    openerTabId: openerTab?.id,
  });
}

async function handleOpenReader(tab: ChromeTab): Promise<void> {
  const chrome = getChromeApi();
  if (!chrome) return;

  // 如果当前已在扩展页内，不重复打开。
  const extensionBase = chrome.runtime.getURL('');
  if (tab.url?.startsWith(extensionBase)) return;

  const normalized = tab.url ? normalizeClipUrl(tab.url) : undefined;
  if (!normalized || tab.id === undefined) {
    await openExtensionTab('/desktop/webpages/library', tab);
    return;
  }

  const savedUrls = await loadSavedUrlMap();
  const savedWebpageId = savedUrls[normalized];
  if (savedWebpageId) {
    await openExtensionTab(
      `/desktop/webpages/library/${encodeURIComponent(savedWebpageId)}?mode=reader&sourceTabId=${tab.id}`,
      tab,
    );
    return;
  }

  try {
    const clipId = await captureTabMhtml(tab);
    await openExtensionTab(
      `/desktop/webpages/library?mode=reader&clip=${encodeURIComponent(clipId)}&sourceTabId=${tab.id}`,
      tab,
    );
  } catch {
    await openExtensionTab('/desktop/webpages/library?mode=reader&clipError=capture', tab);
  }
}

async function handleQuickSave(tab: ChromeTab): Promise<void> {
  const chrome = getChromeApi();
  if (!chrome || tab.id === undefined || !tab.url || !normalizeClipUrl(tab.url)) return;

  let clipId: string;
  try {
    clipId = await captureTabMhtml(tab);
  } catch {
    return;
  }

  // 若已有打开的扩展页，直接在后台加密导入并点亮当前页绿勾，不打断浏览。
  const extensionTabs = await chrome.tabs.query({ url: `${chrome.runtime.getURL('index.html')}*` });
  for (const extTab of extensionTabs) {
    if (extTab.id === undefined) continue;
    try {
      const response = await chrome.tabs.sendMessage<ImportPendingClipResponse>(extTab.id, {
        type: 'import-pending-clip',
        clipId,
      } satisfies ExtensionRuntimeMessage);
      if (response?.ok) {
        await updateTabBadge(tab);
        return;
      }
    } catch {
      // 该扩展页可能处于未初始化态或刚关闭，尝试下一个或回退到打开新标签页。
    }
  }

  await openExtensionTab(
    `/desktop/webpages/library?mode=reader&clip=${encodeURIComponent(clipId)}&autoSave=1&sourceTabId=${tab.id}`,
    tab,
  );
}

async function setupContextMenus(): Promise<void> {
  const chrome = getChromeApi();
  if (!chrome?.contextMenus) return;
  await chrome.contextMenus.removeAll().catch(() => undefined);
  chrome.contextMenus.create({
    id: MENU_OPEN_READER,
    title: '在 HamsterBase 阅读模式中打开',
    contexts: ['page'],
  });
  chrome.contextMenus.create({
    id: MENU_QUICK_SAVE,
    title: '保存网页快照到 HamsterBase',
    contexts: ['page'],
  });
  chrome.contextMenus.create({
    id: MENU_OPEN_LIBRARY,
    title: '打开 HamsterBase 资料库',
    contexts: ['action', 'page'],
  });
}

function registerExtensionListeners(): void {
  const chrome = getChromeApi();
  if (!chrome) return;

  chrome.runtime.onInstalled.addListener(() => {
    void setupContextMenus();
    void pruneExpiredClips().catch(() => undefined);
    void refreshAllActiveTabBadges();
  });

  chrome.action.onClicked.addListener((tab) => {
    void handleOpenReader(tab);
  });

  chrome.contextMenus?.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU_OPEN_LIBRARY) {
      void openExtensionTab('/desktop/webpages/library', tab);
      return;
    }
    if (!tab) return;
    if (info.menuItemId === MENU_OPEN_READER) {
      void handleOpenReader(tab);
    } else if (info.menuItemId === MENU_QUICK_SAVE) {
      void handleQuickSave(tab);
    }
  });

  chrome.commands?.onCommand.addListener((command, tab) => {
    if (command !== COMMAND_QUICK_SAVE) return;
    if (tab) {
      void handleQuickSave(tab);
      return;
    }
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([active]) => {
      if (active) void handleQuickSave(active);
    });
  });

  chrome.tabs.onActivated.addListener(({ tabId }) => {
    void chrome.tabs
      .get(tabId)
      .then((tab) => updateTabBadge(tab))
      .catch(() => undefined);
  });

  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (changeInfo.url || changeInfo.status === 'complete') {
      void updateTabBadge(tab);
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && EXTENSION_SAVED_URLS_KEY in changes) {
      void refreshAllActiveTabBadges();
    }
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id && sender.id !== chrome.runtime.id) return;
    if (!message || typeof message !== 'object') return;
    const msg = message as ExtensionRuntimeMessage;
    if (msg.type === 'refresh-badges') {
      void refreshAllActiveTabBadges().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg.type === 'recapture-tab') {
      void chrome.tabs
        .get(msg.tabId)
        .then((tab) => captureTabMhtml(tab))
        .then((clipId) => sendResponse({ ok: true, clipId } satisfies RecaptureTabResponse))
        .catch((error) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          } satisfies RecaptureTabResponse),
        );
      return true;
    }
  });

  // 供浏览器自动化在 Service Worker 内直接触发与工具栏图标/快捷键一致的动作入口。
  const workerGlobal = globalThis as {
    __hamsterbaseExtensionAction?: (
      action: 'open-reader' | 'quick-save',
      tabId: number,
    ) => Promise<void>;
  };
  workerGlobal.__hamsterbaseExtensionAction = async (action, tabId) => {
    const tab = await chrome.tabs.get(tabId);
    if (action === 'quick-save') {
      await handleQuickSave(tab);
      return;
    }
    await handleOpenReader(tab);
  };
}

registerExtensionListeners();
