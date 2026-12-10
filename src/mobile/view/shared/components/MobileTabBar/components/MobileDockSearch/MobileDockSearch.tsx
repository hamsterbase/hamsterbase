import { Search, X } from 'lucide-react';
import { useCallback, useId, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { localize } from '@/base/locales/nls';
import {
  MOBILE_SEARCH_PATH,
  MOBILE_SEARCH_QUERY_PARAM,
  mobileSearchQuery,
  type MobileHomeTabId,
  type MobileSearchLocationState,
} from '@/mobile/services/routes/mobileRoutes';

export interface MobileDockSearchProps {
  /** 是否位于搜索页：否时收起为底栏右侧的圆形搜索入口，是时展开为搜索框。 */
  readonly active: boolean;
  /** 当前所在分区；从一级页进入搜索时记入搜索页的路由状态。 */
  readonly homeTab: MobileHomeTabId;
  /** 搜索输入框聚焦状态变化通知。 */
  readonly onFocusChange?: (focused: boolean) => void;
}

// 按下按钮时不让输入框失焦，避免键盘先收起再弹出，以及底栏在两种布局间来回切换。
const keepInputFocus = (event: MouseEvent) => event.preventDefault();

/**
 * 底栏搜索框：一级页中显示为圆形搜索入口，点击后原地展开为搜索框并立即弹出键盘。
 * 输入框始终挂载，才能在点击事件中同步聚焦；移动端只在用户手势内聚焦时弹出键盘。
 * 搜索页根据地址中的关键词显示结果。
 */
export function MobileDockSearch({ active, homeTab, onFocusChange }: MobileDockSearchProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inputId = useId();

  const urlQuery = active
    ? (new URLSearchParams(location.search).get(MOBILE_SEARCH_QUERY_PARAM) ?? '')
    : '';
  // 输入框使用本地状态，避免路由异步更新打断输入法组字。
  const [query, setQuery] = useState(urlQuery);
  const [locationKey, setLocationKey] = useState(location.key);
  if (location.key !== locationKey) {
    setLocationKey(location.key);
    // 前进或后退时以地址中的关键词为准；输入时替换地址和点击进入搜索页不覆盖输入框。
    if (navigationType === 'POP') setQuery(urlQuery);
  }

  // 离开搜索页、收起为圆形入口时让输入框失焦，下次点击入口时才能重新聚焦并弹出键盘。
  const blurOnCollapse = useCallback((trigger: HTMLButtonElement | null) => {
    if (trigger) inputRef.current?.blur();
  }, []);

  const updateQuery = (next: string) => {
    setQuery(next);
    // 只替换查询参数并保留路由状态中的来源分区。路径不变（如带结尾斜杠的地址），
    // 滚动恢复才会把它视为同一页面改写地址，而不是离开页面。
    void navigate(
      {
        pathname: active ? location.pathname : MOBILE_SEARCH_PATH,
        search: mobileSearchQuery(next),
      },
      {
        replace: true,
        state: active
          ? location.state
          : ({ homeTab, fromHomeEntry: false } satisfies MobileSearchLocationState),
      },
    );
  };

  const openSearch = () => {
    setQuery('');
    inputRef.current?.focus({ preventScroll: true });
    const state: MobileSearchLocationState = { homeTab, fromHomeEntry: true };
    void navigate(MOBILE_SEARCH_PATH, { state });
  };

  return (
    <>
      <div
        className={active ? 'm-dock-search is-expanded' : 'm-dock-search'}
        data-testid="mobile-dock-search"
      >
        {/* 放大镜位于输入框外，用 label 关联后点击它同样聚焦输入框。 */}
        <label htmlFor={inputId} className="m-dock-search-label" onMouseDown={keepInputFocus}>
          <Search aria-hidden size={18} strokeWidth={1.65} />
        </label>
        <input
          ref={inputRef}
          id={inputId}
          className="m-dock-search-input"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label={localize('search.title')}
          aria-hidden={active ? undefined : true}
          tabIndex={active ? undefined : -1}
          placeholder={localize('mobile.search')}
          value={query}
          data-testid="mobile-search-input"
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          onChange={(event) => updateQuery(event.target.value)}
          onKeyDown={(event) => {
            // 按下键盘上的搜索键后收起键盘，便于浏览结果。
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.currentTarget.blur();
            }
          }}
        />
        {active && query ? (
          <button
            type="button"
            className="m-dock-search-clear"
            aria-label={localize('mobile.searchClear')}
            data-testid="mobile-search-clear"
            onMouseDown={keepInputFocus}
            onClick={() => {
              updateQuery('');
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <span className="m-dock-search-clear-dot" aria-hidden>
              <X size={11} strokeWidth={3} />
            </span>
          </button>
        ) : null}
        {active ? null : (
          <button
            ref={blurOnCollapse}
            type="button"
            className="m-dock-search-trigger"
            aria-label={localize('mobile.search')}
            data-testid="mobile-tab-search"
            onClick={openSearch}
          />
        )}
      </div>
      {active ? (
        <button
          type="button"
          className="m-dock-button m-dock-search-dismiss"
          aria-label={localize('mobile.searchDismiss')}
          data-testid="mobile-search-dismiss"
          onMouseDown={keepInputFocus}
          onClick={() => inputRef.current?.blur()}
        >
          <X aria-hidden size={18} strokeWidth={1.8} />
        </button>
      ) : null}
    </>
  );
}
