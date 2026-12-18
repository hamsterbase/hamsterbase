import { parseHttpUrl, type CatalogEntry } from '@hamsterbase/domain';
import {
  CaseSensitive,
  Check,
  CheckCheck,
  ExternalLink,
  Highlighter,
  Languages,
  Link2,
  LoaderCircle,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import type { MobileReaderTool } from '@/mobile/view/shared/components/MobileReaderTools/MobileReaderTools';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';

export type ReaderToolSheet = 'annotations' | 'appearance' | 'translation' | 'delete' | 'tools';

/** 网页阅读页底部工具：已读、收藏、阅读工具、原链接与删除，只存链接的书签没有正文工具。 */
export function useReaderTools(
  webpage: CatalogEntry | undefined,
  openSheet: (sheet: ReaderToolSheet) => void,
): readonly MobileReaderTool[] {
  const imports = useService(IWebImportHost);
  const reader = useService(IMobileReaderService);
  const browsing = useService(IMobileBrowsingService);
  const toast = useService(IMobileToastService);
  useWatchEvent(reader.onDidChange);
  const [toggling, setToggling] = useState(false);

  if (!webpage) return [];

  const runToggle = async (task: () => Promise<void>) => {
    if (toggling) return;
    setToggling(true);
    try {
      await task();
    } catch (cause) {
      toast.show({ message: errorMessage(cause), variant: 'error' });
    } finally {
      setToggling(false);
    }
  };

  const { displayMode, readerStatus } = reader.state;
  const translation = reader.translation;
  const tools: MobileReaderTool[] = [
    {
      id: 'read',
      label: localize(webpage.isRead ? 'library.markUnread' : 'library.markRead'),
      name: localize('library.markRead'),
      icon: webpage.isRead ? (
        <CheckCheck size={19} strokeWidth={2} />
      ) : (
        <Check size={19} strokeWidth={1.8} />
      ),
      pressed: webpage.isRead,
      disabled: toggling,
      testId: 'mobile-reader-read',
      onSelect: () => void runToggle(() => browsing.toggleRead(webpage)),
    },
    {
      id: 'favorite',
      label: localize(webpage.isFavorite ? 'library.removeFavorite' : 'library.addFavorite'),
      name: localize('library.addFavorite'),
      icon: (
        <Star size={19} strokeWidth={1.8} fill={webpage.isFavorite ? 'currentColor' : 'none'} />
      ),
      pressed: webpage.isFavorite,
      disabled: toggling,
      testId: 'mobile-reader-favorite',
      onSelect: () => void runToggle(() => browsing.toggleFavorite(webpage)),
    },
  ];

  if (webpage.fileType !== 'url') {
    tools.push(
      {
        id: 'annotations',
        label: localize('annotation.openList'),
        icon: <Highlighter size={18} strokeWidth={1.75} />,
        opensDialog: true,
        testId: 'mobile-reader-annotations',
        onSelect: () => openSheet('annotations'),
      },
      {
        id: 'appearance',
        label: localize('reader.appearance'),
        icon: <CaseSensitive size={21} strokeWidth={1.75} />,
        disabled: displayMode !== 'reader' || readerStatus !== 'ready',
        opensDialog: true,
        testId: 'mobile-reader-appearance-action',
        onSelect: () => openSheet('appearance'),
      },
    );
    if (!imports.native?.hideTranslationEntries) {
      tools.push(
        {
          id: 'translation',
          label: localize(translation.active ? 'translation.off' : 'translation.start'),
          name: localize('translation.start'),
          icon: translation.loading ? (
            <LoaderCircle size={18} strokeWidth={1.8} className="m-spin" />
          ) : (
            <Languages size={18} strokeWidth={1.8} />
          ),
          disabled: readerStatus !== 'ready',
          testId: 'mobile-reader-translation',
          onSelect: () => reader.toggleTranslation(),
        },
        {
          id: 'translation-options',
          label: localize('translation.options'),
          icon: <SlidersHorizontal size={17} strokeWidth={1.75} />,
          opensDialog: true,
          testId: 'mobile-reader-translation-options',
          onSelect: () => openSheet('translation'),
        },
      );
    }
  }

  if (parseHttpUrl(webpage.url)) {
    tools.push(
      {
        id: 'open-original',
        label: localize('webpage.openOriginal'),
        icon: <ExternalLink size={18} strokeWidth={1.8} />,
        onSelect: () => browsing.openOriginal(webpage.url),
      },
      {
        id: 'copy-url',
        label: localize('webpage.copyUrl'),
        icon: <Link2 size={18} strokeWidth={1.8} />,
        onSelect: () => void browsing.copyOriginalLink(webpage.url),
      },
    );
  }

  tools.push({
    id: 'delete',
    label: localize('webpage.delete'),
    icon: <Trash2 size={18} strokeWidth={1.8} />,
    danger: true,
    overflowOnly: true,
    opensDialog: true,
    testId: 'mobile-reader-delete',
    onSelect: () => openSheet('delete'),
  });
  return tools;
}
