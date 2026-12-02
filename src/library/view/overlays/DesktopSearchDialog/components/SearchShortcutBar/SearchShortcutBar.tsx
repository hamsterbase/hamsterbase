import { ArrowDown, ArrowUp, CornerDownLeft } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import { searchStyles } from '@/library/view/overlays/DesktopSearchDialog/styles/searchStyles';

const keyIcon = { 'aria-hidden': true, size: 10, strokeWidth: 1.75 } as const;

/** 搜索面板底部的快捷键提示：回车打开、方向键切换、Esc 关闭。 */
export function SearchShortcutBar() {
  return (
    <footer className={searchStyles.ShortcutBar}>
      <span className={searchStyles.Shortcut}>
        <span className={searchStyles.Keys}>
          <kbd className={searchStyles.Key}>
            <CornerDownLeft {...keyIcon} />
          </kbd>
        </span>
        {localize('search.open')}
      </span>
      <span className={searchStyles.Shortcut}>
        <span className={searchStyles.Keys}>
          <kbd className={searchStyles.Key}>
            <ArrowUp {...keyIcon} />
          </kbd>
          <kbd className={searchStyles.Key}>
            <ArrowDown {...keyIcon} />
          </kbd>
        </span>
        {localize('search.navigate')}
      </span>
      <span className={cx(searchStyles.Shortcut, searchStyles.ShortcutEnd)}>
        <span className={searchStyles.Keys}>
          <kbd className={searchStyles.Key}>esc</kbd>
        </span>
        {localize('common.close')}
      </span>
    </footer>
  );
}
