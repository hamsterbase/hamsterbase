import { useId } from 'react';
import { FileText } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { cx } from '@/base/styles/cx';
import { webpageDomain } from '@/core/filter/webpageRules';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { searchStyles } from '@/library/view/overlays/DesktopSearchDialog/styles/searchStyles';
import { SearchPanel } from '@/library/view/overlays/DesktopSearchDialog/components/SearchPanel/SearchPanel';
import { SearchShortcutBar } from '@/library/view/overlays/DesktopSearchDialog/components/SearchShortcutBar/SearchShortcutBar';
import {
  DESKTOP_SEARCH_DIALOG_ID,
  DesktopSearchController,
} from '@/library/view/overlays/DesktopSearchDialog/components/DesktopSearchController';

export function DesktopSearchDialog() {
  const listId = useId();
  const sectionId = useId();
  const desktopOverlayService = useService(IDesktopOverlayService);
  useWatchEvent(desktopOverlayService.onOverlayChange);
  const controller =
    desktopOverlayService.getOverlay<DesktopSearchController>(DESKTOP_SEARCH_DIALOG_ID);
  useWatchEvent(controller?.onStatusChange);
  if (!controller) return null;
  const { results, activeId } = controller;

  return (
    <SearchPanel
      label={localize('search.title')}
      zIndex={controller.zIndex}
      data-testid={desktopTestIds.searchDialog}
      onClose={() => controller.close()}
    >
      <div className={searchStyles.InputBar}>
        <input
          ref={controller.attachInput}
          className={searchStyles.Input}
          type="text"
          role="combobox"
          aria-label={localize('search.title')}
          aria-autocomplete="list"
          aria-expanded={results.length > 0}
          aria-controls={results.length > 0 ? listId : undefined}
          aria-activedescendant={activeId ? `${listId}-${activeId}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={localize('search.placeholder')}
          value={controller.query}
          data-testid={desktopTestIds.searchInput}
          onChange={(event) => controller.setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (controller.handleKey(event.key, event.nativeEvent.isComposing)) {
              event.preventDefault();
            }
          }}
        />
      </div>
      {controller.searching ? (
        <div ref={controller.attachList} className={searchStyles.List}>
          {results.length > 0 ? (
            <>
              <div id={sectionId} className={searchStyles.Section}>
                {localize('search.results', { query: controller.query.trim() })}
              </div>
              <div id={listId} role="listbox" aria-labelledby={sectionId}>
                {results.map((webpage) => (
                  <div
                    key={webpage.id}
                    id={`${listId}-${webpage.id}`}
                    role="option"
                    aria-selected={webpage.id === activeId}
                    className={cx(
                      searchStyles.Result,
                      webpage.id === activeId && searchStyles.ResultActive,
                    )}
                    data-search-result={webpage.id}
                    data-testid={desktopTestIds.searchResult}
                    onPointerMove={() => controller.setActive(webpage.id)}
                    onClick={() => controller.open(webpage.id)}
                  >
                    <FileText aria-hidden className={searchStyles.ResultIcon} strokeWidth={1.5} />
                    <span className={searchStyles.ResultTitle}>{webpage.title}</span>
                    <span className={searchStyles.ResultMeta}>
                      {webpageDomain(webpage.url) || localize('library.localSnapshot')}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div
              className={searchStyles.Empty}
              role="status"
              data-testid={desktopTestIds.searchEmpty}
            >
              {localize('search.noResults')}
            </div>
          )}
        </div>
      ) : null}
      <SearchShortcutBar />
    </SearchPanel>
  );
}
