import { translationLanguages, type TranslationMode } from '@hamsterbase/domain';
import { Button, Popover, Segmented, Select, type PopoverAnchor } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { languageName } from '@/base/webpage-translation/translationConfig';
import { ITranslationService } from '@/services/translation/common/translationService';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';

/** 桌面端翻译选项浮层：从阅读器更多菜单打开，样式与锚点对齐阅读外观浮层。 */
export function TranslationOptionsPopover({
  open,
  onOpenChange,
  anchor,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly anchor?: PopoverAnchor;
}) {
  const interaction = useService(IWebpageInteractionService);
  const service = useService(ITranslationService);
  useWatchEvent(interaction.onDidChangeTranslation);
  useWatchEvent(interaction.onDidChangeReaderMode);
  useWatchEvent(service.onDidChange);

  const translation = interaction.translation;
  const disabled = interaction.readerMode.status !== 'ready' || (!service.ready && !service.error);
  const label = localize('translation.options');

  const modeItems: readonly { readonly value: TranslationMode; readonly label: string }[] = [
    { value: 'bilingual', label: localize('translation.bilingual') },
    { value: 'translated-only', label: localize('translation.translatedOnly') },
  ];

  const languageOptions = ['app', ...translationLanguages].map((value) => ({
    value,
    label: languageName(value),
  }));

  return (
    <Popover
      anchor={anchor}
      align="end"
      offset={6}
      backdrop
      open={open}
      onOpenChange={onOpenChange}
      aria-label={label}
      className="w-[292px] max-w-[calc(100vw-24px)] !p-4"
    >
      <h2 className="mb-3 text-sm font-semibold text-ink">{label}</h2>
      <div className="grid gap-3.5 text-ui-body">
        <div className="grid gap-1.5">
          <span className="text-label font-medium text-muted">{localize('translation.mode')}</span>
          <Segmented
            aria-label={localize('translation.mode')}
            disabled={disabled}
            value={translation.mode}
            items={modeItems}
            onChange={(displayMode) => translation.setOptions({ displayMode })}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-label font-medium text-muted">
            {localize('translation.target')}
          </span>
          <Select
            size="small"
            aria-label={localize('translation.target')}
            disabled={disabled}
            value={translation.preferredLanguage}
            options={languageOptions}
            onValueChange={(targetLanguage) => translation.setOptions({ targetLanguage })}
          />
        </div>
        <div className="grid gap-2 pt-1">
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={() => {
              onOpenChange(false);
              interaction.showTranslation(true);
            }}
          >
            {localize('translation.restart')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
              interaction.openTranslationSettings();
            }}
          >
            {localize('translation.settings')}
          </Button>
        </div>
      </div>
    </Popover>
  );
}
