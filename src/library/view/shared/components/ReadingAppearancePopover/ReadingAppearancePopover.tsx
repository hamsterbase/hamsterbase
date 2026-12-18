import { IconButton, Popover, Segmented, type PopoverAnchor } from '@hamsterbase-modules/ui';
import { AArrowDown, AArrowUp, CaseSensitive, SlidersHorizontal, SunMoon } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import type { BrowserTheme } from '@/base/browser/browserPreferences';
import {
  EBOOK_PDF_FITS,
  EBOOK_READING_MODES,
  EBOOK_SETTING_RANGES,
  ebookReadingMode,
  type EbookLayoutKind,
  type EbookSettings,
} from '@/base/ebook-reader/ebookSettings';
import { localize } from '@/base/locales/nls';
import { EbookSettingsSegment } from '@/base/react/EbookSettingsSegment/EbookSettingsSegment';
import { EbookSettingsStepper } from '@/base/react/EbookSettingsStepper/EbookSettingsStepper';
import '@/base/react/ReaderAppearanceControls/readerAppearanceControls.css';
import {
  READER_FONT_SIZE_LIMITS,
  READER_PAPER_THEMES,
  type ReaderAppearance,
  type ReaderPaperTheme,
} from '@/base/webpage-reader/readerAppearance';
import { ReadingCustomizeDialog } from '../ReadingCustomizeDialog/ReadingCustomizeDialog';
import './readingAppearance.css';

function handlePaperKey(event: KeyboardEvent<HTMLDivElement>, role: 'radio' | 'tab') {
  const options = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(`[role="${role}"]`),
  );
  const current = options.findIndex((option) => option === event.target);
  if (current < 0) return;
  const next =
    event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? current + 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? current - 1
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? options.length - 1
            : undefined;
  if (next === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  const choice = options[(next + options.length) % options.length]!;
  choice.focus();
  choice.click();
}

export type ReadingAppearancePopoverProps = (
  | {
      readonly media: 'webpage';
      readonly value: ReaderAppearance;
      readonly onChange: (change: Partial<ReaderAppearance>) => void;
    }
  | {
      readonly media: 'ebook';
      readonly layout: EbookLayoutKind;
      readonly value: EbookSettings;
      readonly onChange: (change: Partial<EbookSettings>) => void;
    }
) & {
  readonly anchor?: PopoverAnchor;
  readonly appTheme: BrowserTheme;
  readonly triggerLabel: string;
  readonly triggerTestId?: string;
  readonly customizeTestId?: string;
  readonly onReset: () => void;
  readonly onOutsideClose?: () => void;
};

/** 网页、EPUB 与 PDF 共用的一级阅读排版浮层：保留极简高频项 + 共享纸张主题 + 详细设置弹窗入口。 */
export function ReadingAppearancePopover(props: ReadingAppearancePopoverProps) {
  const { anchor, triggerLabel, triggerTestId, customizeTestId, onReset, onOutsideClose } = props;
  const [open, setOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const iconSize = 16;

  const isEbook = props.media === 'ebook';
  const isPdf = isEbook && props.layout === 'pdf';
  const themeRole = isEbook ? 'radio' : 'tab';
  const showFontSize = props.media === 'webpage' || (isEbook && props.layout === 'reflowable');
  const paperTheme: ReaderPaperTheme = props.value.paperTheme;
  const readingMode = isEbook ? ebookReadingMode(props.value, props.layout) : undefined;

  return (
    <>
      <Popover
        anchor={anchor}
        align="end"
        offset={6}
        padding="none"
        backdrop
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next && document.activeElement !== triggerRef.current) onOutsideClose?.();
        }}
        aria-label={triggerLabel}
        className="hb-reading-popover"
        trigger={
          <IconButton
            ref={triggerRef}
            variant="ghost"
            pressed={open || customizeOpen}
            title={triggerLabel}
            aria-label={triggerLabel}
            data-testid={triggerTestId}
          >
            <CaseSensitive aria-hidden size={18} strokeWidth={1.6} />
          </IconButton>
        }
      >
        <div className="hb-reading-popover-header">
          <h2 className="hb-reading-popover-title">{localize('ebook.settings')}</h2>
          <button type="button" className="hb-reading-reset-btn" onClick={onReset}>
            {localize('ebook.resetSettings')}
          </button>
        </div>

        <div className="hb-reading-popover-body hb-ebook-settings">
          {isEbook && readingMode ? (
            <div className="hb-reading-popover-section">
              <EbookSettingsSegment
                label={localize('ebook.mode')}
                choices={EBOOK_READING_MODES}
                value={readingMode}
                optionLabel={(choice) => localize(`ebook.mode.${choice}`)}
                onChange={(next) => props.onChange(isPdf ? { pdfMode: next } : { mode: next })}
                Segmented={Segmented}
              />
              {isPdf && readingMode !== 'scroll' ? (
                <EbookSettingsSegment
                  label={localize('ebook.pdfFit')}
                  choices={EBOOK_PDF_FITS}
                  value={props.value.pdfFit}
                  optionLabel={(fit) => localize(`ebook.pdfFit.${fit}`)}
                  onChange={(pdfFit) => props.onChange({ pdfFit })}
                  Segmented={Segmented}
                />
              ) : null}
            </div>
          ) : null}

          {showFontSize ? (
            <div className="hb-reading-popover-section">
              <EbookSettingsStepper
                label={localize('reader.fontSize')}
                value={props.value.fontSize}
                range={
                  props.media === 'webpage'
                    ? { ...READER_FONT_SIZE_LIMITS.desktop, step: 1 }
                    : EBOOK_SETTING_RANGES.fontSize
                }
                decreaseLabel={localize('reader.decreaseFontSize')}
                increaseLabel={localize('reader.increaseFontSize')}
                Decrease={AArrowDown}
                Increase={AArrowUp}
                iconSize={iconSize}
                onChange={(fontSize) => props.onChange({ fontSize })}
              />
            </div>
          ) : null}

          <div className="hb-reading-popover-section">
            <div className="hb-reader-theme-section" data-field="paperTheme">
              <span className="hb-reader-field-label">{localize('reader.paperTheme')}</span>
              <div
                className="hb-reader-theme-grid"
                role={themeRole === 'tab' ? 'tablist' : 'radiogroup'}
                onKeyDown={(event) => handlePaperKey(event, themeRole)}
                aria-label={localize('reader.paperTheme')}
              >
                {READER_PAPER_THEMES.map((theme) => {
                  const label = localize(`reader.${theme}`);
                  const selected = paperTheme === theme;
                  return (
                    <button
                      key={theme}
                      type="button"
                      role={themeRole}
                      aria-checked={themeRole === 'radio' ? selected : undefined}
                      aria-selected={themeRole === 'tab' ? selected : undefined}
                      tabIndex={selected ? 0 : -1}
                      aria-label={label}
                      title={label}
                      className="hb-reader-theme-swatch"
                      data-reader-theme={theme === 'app' ? undefined : theme}
                      data-theme-option={theme}
                      onClick={() => props.onChange({ paperTheme: theme })}
                    >
                      {theme === 'app' ? (
                        <SunMoon aria-hidden size={iconSize} strokeWidth={1.75} />
                      ) : (
                        <span aria-hidden className="hb-reader-theme-sample">
                          Aa
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="hb-reading-popover-section">
            <button
              type="button"
              className="hb-reading-customize-btn"
              data-testid={customizeTestId}
              onClick={() => {
                setOpen(false);
                setCustomizeOpen(true);
              }}
            >
              <SlidersHorizontal aria-hidden size={14} strokeWidth={1.7} />
              <span>{localize('reader.customize')}</span>
            </button>
          </div>
        </div>
      </Popover>

      {customizeOpen ? (
        <ReadingCustomizeDialog
          {...props}
          open
          onClose={() => {
            setCustomizeOpen(false);
            onOutsideClose?.();
          }}
        />
      ) : null}
    </>
  );
}
