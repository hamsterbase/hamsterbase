import { Search } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IFolderSelectionService } from '@/apps/electron-renderer/services/folder-selection/folderSelectionService';
import { pickerStyles } from '../../styles/pickerStyles';
import { RecentFolderItem } from '../RecentFolderItem/RecentFolderItem';

// 资料库较多时才显示搜索框，少量资料库直接浏览。
const SEARCH_THRESHOLD = 6;

/** 最近资料库列表：上下方向键在行间移动，搜索框中回车打开第一项。 */
export function RecentFolders({
  run,
  busy,
}: {
  readonly run: (operation: () => Promise<unknown>) => Promise<void>;
  readonly busy: boolean;
}) {
  const selection = useService(IFolderSelectionService);
  useWatchEvent(selection.onDidChange);
  const [query, setQuery] = useState('');
  const { recent } = selection;
  const keyword = query.trim().toLocaleLowerCase();
  const rows = recent.filter((item) => item.name.toLocaleLowerCase().includes(keyword));
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (!['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) return;
        const list = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-library-row] button'),
        );
        if (document.activeElement instanceof HTMLInputElement && event.key === 'Enter') {
          event.preventDefault();
          list[0]?.click();
          return;
        }
        if (event.key === 'Enter' || !list.length) return;
        event.preventDefault();
        const index = list.indexOf(document.activeElement as HTMLButtonElement);
        list[(index + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
      }}
    >
      {recent.length >= SEARCH_THRESHOLD ? (
        <label className={pickerStyles.Search}>
          <Search aria-hidden className={pickerStyles.SearchIcon} size={14} strokeWidth={1.7} />
          <input
            aria-label={localize('folder.search')}
            className={pickerStyles.SearchInput}
            placeholder={localize('folder.search')}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      ) : null}
      <div aria-label={localize('folder.recent')} className={pickerStyles.List} role="list">
        {rows.map((entry) => (
          <RecentFolderItem busy={busy} entry={entry} key={entry.folder} run={run} />
        ))}
        {rows.length ? null : <p className={pickerStyles.NoMatch}>{localize('folder.noMatch')}</p>}
      </div>
    </div>
  );
}
