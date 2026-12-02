/** 仅覆盖本扩展使用的 Chrome MV3 API 最小类型，避免在应用包中引入全局扩展类型依赖。 */
export interface ChromeTab {
  readonly id?: number;
  readonly index: number;
  readonly windowId?: number;
  readonly url?: string;
  readonly title?: string;
  readonly active?: boolean;
}

export interface ChromeStorageChange {
  readonly oldValue?: unknown;
  readonly newValue?: unknown;
}

export interface ChromeExtensionApi {
  readonly runtime: {
    readonly id?: string;
    readonly lastError?: { readonly message?: string };
    getURL(path: string): string;
    sendMessage<T = unknown>(message: unknown): Promise<T>;
    readonly onMessage: {
      addListener(
        listener: (
          message: unknown,
          sender: { readonly id?: string; readonly tab?: ChromeTab },
          sendResponse: (response?: unknown) => void,
        ) => boolean | void,
      ): void;
      removeListener(
        listener: (
          message: unknown,
          sender: { readonly id?: string; readonly tab?: ChromeTab },
          sendResponse: (response?: unknown) => void,
        ) => boolean | void,
      ): void;
    };
    readonly onInstalled: {
      addListener(listener: () => void): void;
    };
  };
  readonly storage: {
    readonly local: {
      get(keys: string | readonly string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | readonly string[]): Promise<void>;
    };
    readonly onChanged: {
      addListener(
        listener: (changes: Record<string, ChromeStorageChange>, areaName: string) => void,
      ): void;
    };
  };
  readonly tabs: {
    get(tabId: number): Promise<ChromeTab>;
    query(queryInfo: {
      readonly active?: boolean;
      readonly currentWindow?: boolean;
      readonly url?: string;
    }): Promise<ChromeTab[]>;
    create(createProperties: {
      readonly url: string;
      readonly index?: number;
      readonly active?: boolean;
      readonly openerTabId?: number;
    }): Promise<ChromeTab>;
    update(tabId: number, updateProperties: { readonly active?: boolean }): Promise<ChromeTab>;
    sendMessage<T = unknown>(tabId: number, message: unknown): Promise<T>;
    readonly onActivated: {
      addListener(listener: (activeInfo: { readonly tabId: number }) => void): void;
    };
    readonly onUpdated: {
      addListener(
        listener: (
          tabId: number,
          changeInfo: { readonly url?: string; readonly status?: string },
          tab: ChromeTab,
        ) => void,
      ): void;
    };
  };
  readonly pageCapture: {
    saveAsMHTML(details: { readonly tabId: number }): Promise<Blob | undefined>;
  };
  readonly action: {
    setBadgeText(details: { readonly tabId?: number; readonly text: string }): Promise<void>;
    setBadgeBackgroundColor(details: {
      readonly tabId?: number;
      readonly color: string;
    }): Promise<void>;
    setTitle(details: { readonly tabId?: number; readonly title: string }): Promise<void>;
    readonly onClicked: {
      addListener(listener: (tab: ChromeTab) => void): void;
    };
  };
  readonly contextMenus?: {
    removeAll(): Promise<void>;
    create(properties: {
      readonly id: string;
      readonly title: string;
      readonly contexts: readonly string[];
    }): void;
    readonly onClicked: {
      addListener(
        listener: (info: { readonly menuItemId: string | number }, tab?: ChromeTab) => void,
      ): void;
    };
  };
  readonly commands?: {
    readonly onCommand: {
      addListener(listener: (command: string, tab?: ChromeTab) => void): void;
    };
  };
}

export function getChromeApi(): ChromeExtensionApi | undefined {
  const candidate = (globalThis as { chrome?: Partial<ChromeExtensionApi> }).chrome;
  if (!candidate?.runtime?.id) return undefined;
  return candidate as ChromeExtensionApi;
}

export function isChromeExtensionEnvironment(): boolean {
  return globalThis.location?.protocol === 'chrome-extension:' && getChromeApi() !== undefined;
}
