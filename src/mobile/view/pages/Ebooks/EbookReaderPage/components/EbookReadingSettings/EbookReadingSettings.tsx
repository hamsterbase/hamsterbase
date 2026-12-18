import { Sheet, SettingsGroup } from '@hamsterbase-modules/ui-mobile';
import { AArrowDown, AArrowUp, ChevronLeft, ChevronRight, Minus, Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  DEFAULT_MOBILE_EBOOK_SETTINGS,
  EBOOK_SETTING_RANGES,
  EBOOK_PDF_COLOR_MODES,
  EBOOK_CHINESE_SCRIPTS,
  ebookReadingMode,
  resetEbookSettingsPatch,
  type EbookLayoutKind,
  type EbookPageTurnAnimation,
} from '@/base/ebook-reader/ebookSettings';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { EbookSettingsStepper } from '@/base/react/EbookSettingsStepper/EbookSettingsStepper';
import { ReaderPaperThemePicker } from '@/base/react/ReaderPaperThemePicker/ReaderPaperThemePicker';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileSegmented } from '@/mobile/view/shared/components/MobileSegmented/MobileSegmented';
import { IEbookService } from '@/services/ebook/common/ebookService';

const spacingFields = [
  {
    field: 'lineHeight',
    label: 'reader.lineHeight',
    decrease: 'reader.decreaseLineHeight',
    increase: 'reader.increaseLineHeight',
    unit: '',
  },
  {
    field: 'letterSpacing',
    label: 'ebook.letterSpacing',
    decrease: 'ebook.decreaseLetterSpacing',
    increase: 'ebook.increaseLetterSpacing',
    unit: 'px',
  },
  {
    field: 'paragraphSpacing',
    label: 'ebook.paragraphSpacing',
    decrease: 'ebook.decreaseParagraphSpacing',
    increase: 'ebook.increaseParagraphSpacing',
    unit: 'em',
  },
] as const;

const formatNumber = (n: number) => n.toLocaleString(getCurrentLocale());

export function EbookReadingSettings({
  layout,
  close,
}: {
  layout: EbookLayoutKind;
  close(): void;
}) {
  const { settings } = useService(IEbookService);
  useWatchEvent(settings.onDidChange);
  const value = settings.value;
  const pdf = layout === 'pdf';
  const scrolling = ebookReadingMode(value, layout) === 'scroll';
  const toast = useService(IMobileToastService);
  const reflowable = layout === 'reflowable';
  const [spacing, setSpacing] = useState(false);
  const backButton = useRef<HTMLButtonElement>(null);
  const spacingButton = useRef<HTMLButtonElement>(null);
  const title = localize(spacing ? 'ebook.spacing' : 'ebook.settings');
  const switchPanel = (showSpacing: boolean) => {
    if (showSpacing) backButton.current?.closest('.m-book-settings-panel')?.scrollTo(0, 0);
    setSpacing(showSpacing);
    requestAnimationFrame(() => {
      const target = showSpacing ? backButton : spacingButton;
      target.current?.focus({ preventScroll: showSpacing });
    });
  };
  const reset = () => {
    const previous = resetEbookSettingsPatch(layout, value);
    settings.update(resetEbookSettingsPatch(layout, DEFAULT_MOBILE_EBOOK_SETTINGS));
    toast.show({
      message: localize('ebook.settingsReset'),
      action: { label: localize('common.undo'), run: () => settings.update(previous) },
    });
  };
  return (
    <Sheet
      open
      className="m-ebook-settings-sheet"
      panelClassName="m-book-settings-panel"
      aria-label={title}
      onClose={close}
      onCancel={(event) => {
        const source = event.nativeEvent;
        if (
          spacing &&
          (source.isTrusted || (source instanceof CustomEvent && source.detail === 'back'))
        ) {
          event.preventDefault();
          switchPanel(false);
        }
      }}
      data-testid="mobile-ebook-settings"
    >
      <div className="m-ebook-settings">
        <header className="m-book-settings-header">
          <button
            ref={backButton}
            type="button"
            className="m-icon-button"
            aria-label={localize(spacing ? 'common.back' : 'common.close')}
            onClick={() => (spacing ? switchPanel(false) : close())}
          >
            {spacing ? <ChevronLeft aria-hidden size={21} /> : <X aria-hidden size={18} />}
          </button>
          <h2>{title}</h2>
          {spacing ? (
            <button
              type="button"
              className="m-icon-button"
              aria-label={localize('common.close')}
              onClick={close}
            >
              <X aria-hidden size={18} />
            </button>
          ) : (
            <button type="button" className="m-book-settings-reset" onClick={reset}>
              {localize('ebook.resetSettings')}
            </button>
          )}
        </header>
        <div className="m-book-settings-pages">
          <div className="hb-reader-appearance-fields" inert={spacing}>
            {reflowable && (
              <EbookSettingsStepper
                label={localize('reader.fontSize')}
                range={EBOOK_SETTING_RANGES.fontSize}
                value={value.fontSize}
                displayValue={formatNumber(value.fontSize)}
                decreaseLabel={localize('reader.decreaseFontSize')}
                increaseLabel={localize('reader.increaseFontSize')}
                Decrease={AArrowDown}
                Increase={AArrowUp}
                iconSize={18}
                onChange={(fontSize) => settings.update({ fontSize })}
              />
            )}
            <ReaderPaperThemePicker
              device="mobile"
              compact
              theme={value.paperTheme}
              onChange={(paperTheme) => settings.update({ paperTheme })}
            />
            <div className="m-book-setting-options">
              <span className="hb-reader-field-label">{localize('ebook.mode')}</span>
              <MobileSegmented<EbookPageTurnAnimation | 'scroll'>
                label={localize('ebook.mode')}
                value={scrolling ? 'scroll' : value.pageTurnAnimation}
                options={[
                  { value: 'none', label: localize('ebook.mode.instant') },
                  { value: 'cover', label: localize('ebook.animation.cover') },
                  { value: 'curl', label: localize('ebook.animation.curl') },
                  { value: 'slide', label: localize('ebook.animation.slide') },
                  { value: 'scroll', label: localize('ebook.mode.scroll') },
                ]}
                onChange={(choice) => {
                  const mode = choice === 'scroll' ? 'scroll' : 'single';
                  settings.update({
                    ...(pdf ? { pdfMode: mode } : { mode }),
                    ...(choice !== 'scroll' && { pageTurnAnimation: choice }),
                  });
                }}
              />
            </div>

            {reflowable && (
              <>
                <div className="m-book-setting-options">
                  <span className="hb-reader-field-label">{localize('ebook.chineseScript')}</span>
                  <MobileSegmented
                    label={localize('ebook.chineseScript')}
                    value={value.chineseScript}
                    options={EBOOK_CHINESE_SCRIPTS.map((script) => ({
                      value: script,
                      label: localize(`ebook.chineseScript.${script}`),
                    }))}
                    onChange={(chineseScript) => settings.update({ chineseScript })}
                  />
                </div>

                <button
                  ref={spacingButton}
                  type="button"
                  className="m-book-spacing-entry"
                  onClick={() => switchPanel(true)}
                >
                  <span className="hb-reader-field-label">{localize('ebook.spacing')}</span>
                  <span>
                    {localize('ebook.spacingSummary', {
                      line: formatNumber(value.lineHeight),
                      paragraph: formatNumber(value.paragraphSpacing),
                    })}
                  </span>
                  <ChevronRight aria-hidden size={16} />
                </button>
              </>
            )}
            {pdf && (
              <>
                {!scrolling && (
                  <MobileSegmented
                    label={localize('ebook.pdfFit')}
                    value={value.pdfFit}
                    options={[
                      { value: 'page', label: localize('ebook.pdfFit.page') },
                      { value: 'width', label: localize('ebook.pdfFit.width') },
                    ]}
                    onChange={(pdfFit) => settings.update({ pdfFit })}
                  />
                )}
                <SettingsGroup
                  items={[
                    {
                      type: 'select',
                      id: 'colors',
                      title: localize('ebook.pdfColorMode'),
                      value: value.pdfColorMode,
                      options: EBOOK_PDF_COLOR_MODES.map((mode) => ({
                        label: localize(`ebook.pdfColorMode.${mode}`),
                        value: mode,
                      })),
                      onChange: (next) =>
                        settings.update({
                          pdfColorMode: EBOOK_PDF_COLOR_MODES.find((mode) => mode === next),
                        }),
                    },
                  ]}
                />
              </>
            )}
          </div>
          {spacing && (
            <div className="hb-reader-appearance-fields m-book-spacing-fields">
              {spacingFields.map(({ field, label, decrease, increase, unit }) => (
                <EbookSettingsStepper
                  key={field}
                  label={localize(label)}
                  range={EBOOK_SETTING_RANGES[field]}
                  value={value[field]}
                  displayValue={formatNumber(value[field]) + unit}
                  decreaseLabel={localize(decrease)}
                  increaseLabel={localize(increase)}
                  Decrease={Minus}
                  Increase={Plus}
                  iconSize={17}
                  onChange={(next) => settings.update({ [field]: next })}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
