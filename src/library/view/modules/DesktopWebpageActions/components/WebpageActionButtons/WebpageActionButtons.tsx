import { useMenu } from '@/library/view/shared/hooks/useMenu';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { menuStyles } from '@/library/view/shared/styles/menuStyles';
import { Check, CheckCheck, Ellipsis, Star } from 'lucide-react';
import { IconButton, Menu } from '@hamsterbase/ui';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { useRef, useState } from 'react';
import { ITranslationService } from '@/services/translation/common/translationService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import type { CatalogEntry } from '@/core/documentModels';
import { useService } from '@/base/react/useService';
import { readerStyles } from '@/library/view/shared/styles/readerStyles';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import { ReaderAppearancePopover } from '../ReaderAppearancePopover/ReaderAppearancePopover';
import { TranslationOptionsPopover } from '../TranslationOptionsPopover/TranslationOptionsPopover';

/** 已读与收藏切换；切换网页时重新挂载以清除进行中的状态与错误。 */
export function WebpageActionButtons({
  webpage,
  deleted = false,
}: {
  readonly webpage: CatalogEntry;
  readonly deleted?: boolean;
}) {
  const webpageService = useService(IWebpageService);
  const interaction = useService(IWebpageInteractionService);
  const translationService = useService(ITranslationService);
  useWatchEvent(interaction.onDidChangeReaderMode);
  useWatchEvent(interaction.onDidChangeTranslation);
  useWatchEvent(translationService.onDidChange);
  const { displayMode, status } = interaction.readerMode;
  const { isRead, isFavorite } = webpage;
  const actionsRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [translationOptionsOpen, setTranslationOptionsOpen] = useState(false);
  const translationDisabled =
    status !== 'ready' || (!translationService.ready && !translationService.error);
  const menu = useMenu(desktopMenus.webpageActions, {
    webpage,
    row: false,
    deleted,
    translation: {
      active: interaction.translation.active,
      disabled: translationDisabled,
      openOptions: () => setTranslationOptionsOpen(true),
    },
  });
  const readLabel = localize(isRead ? 'library.markUnread' : 'library.markRead');
  const favoriteLabel = localize(isFavorite ? 'library.removeFavorite' : 'library.addFavorite');
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (value) {
      setError(errorMessage(value));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={actionsRef} className={readerStyles.Actions}>
      {/* 操作组靠右对齐，外观按钮放在最左侧，出现或隐藏时不会挤动其余按钮。 */}
      {displayMode === 'reader' && status === 'ready' ? (
        <ReaderAppearancePopover anchor={actionsRef} />
      ) : null}
      <IconButton
        aria-label={readLabel}
        title={readLabel}
        pressed={isRead}
        variant="ghost"
        disabled={busy}
        onClick={() => void run(() => webpageService.updateReadState(!isRead))}
      >
        {isRead ? (
          <CheckCheck aria-hidden size={15} strokeWidth={1.6} />
        ) : (
          <Check aria-hidden size={15} strokeWidth={1.6} />
        )}
      </IconButton>
      <IconButton
        aria-label={favoriteLabel}
        title={favoriteLabel}
        pressed={isFavorite}
        variant="ghost"
        disabled={busy}
        onClick={() => void run(() => webpageService.updateFavorite(!isFavorite))}
      >
        <Star size={16} strokeWidth={1.5} fill={isFavorite ? 'currentColor' : 'none'} />
      </IconButton>
      <Menu align="end" size="small" className={menuStyles.Library} items={menu}>
        <IconButton
          variant="ghost"
          aria-label={localize('webpage.actions')}
          title={localize('webpage.actions')}
        >
          <Ellipsis size={16} strokeWidth={1.5} />
        </IconButton>
      </Menu>
      <TranslationOptionsPopover
        open={translationOptionsOpen}
        onOpenChange={setTranslationOptionsOpen}
        anchor={actionsRef}
      />
      {error ? (
        <p role="alert" className={readerStyles.ActionError}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
