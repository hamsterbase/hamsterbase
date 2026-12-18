import { Check, SunMoon } from 'lucide-react';
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { localize } from '@/base/locales/nls';
import {
  READER_PAPER_THEMES,
  type ReaderAppearance,
  type ReaderDevice,
} from '@/base/webpage-reader/readerAppearance';
import '../ReaderAppearanceControls/readerAppearanceControls.css';

export function ReaderPaperThemePicker({
  device,
  theme: paperTheme,
  compact,
  onChange,
}: {
  device: ReaderDevice;
  theme: ReaderAppearance['paperTheme'];
  compact?: boolean;
  onChange: (theme: ReaderAppearance['paperTheme']) => void;
}) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const themeLabel = localize('reader.paperTheme');
  const iconSize = device === 'mobile' ? 18 : 16;
  useLayoutEffect(() => {
    if (!compact) return;
    const selected = tabRefs.current[READER_PAPER_THEMES.indexOf(paperTheme)];
    const row = selected?.parentElement;
    if (!selected || !row) return;
    // 只移动色带，scrollIntoView 会在抽屉进场时连同外层遮罩一起滚动。
    const reveal = () => {
      const left = selected.offsetLeft;
      const right = left + selected.offsetWidth;
      if (left < row.scrollLeft) row.scrollLeft = left;
      else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    return () => observer.disconnect();
  }, [compact, paperTheme]);
  const handleThemeKeyDown = (event: KeyboardEvent<HTMLDivElement>, currentIndex: number) => {
    const total = READER_PAPER_THEMES.length;
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % total;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + total) % total;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = total - 1;
    }
    const nextTheme = READER_PAPER_THEMES[nextIndex];
    if (!nextTheme) return;
    event.preventDefault();
    onChange(nextTheme);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <div className="hb-reader-theme-section" data-field="paperTheme" data-compact={compact}>
      {!compact && <span className="hb-reader-field-label">{themeLabel}</span>}
      <div
        className="hb-reader-theme-grid"
        role="tablist"
        aria-label={themeLabel}
        onKeyDown={(event) => {
          const currentIndex = READER_PAPER_THEMES.indexOf(paperTheme);
          handleThemeKeyDown(event, currentIndex >= 0 ? currentIndex : 0);
        }}
      >
        {READER_PAPER_THEMES.map((theme, index) => {
          const selected = paperTheme === theme;
          const optionLabel = localize(`reader.${theme}`);
          return (
            <button
              key={theme}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              tabIndex={selected ? 0 : -1}
              aria-selected={selected}
              aria-label={optionLabel}
              title={optionLabel}
              className="hb-reader-theme-swatch"
              data-reader-theme={theme === 'app' ? undefined : theme}
              data-theme-option={theme}
              onClick={() => onChange(theme)}
            >
              {compact ? (
                <span className="hb-reader-theme-dot" aria-hidden>
                  {theme === 'app' ? <SunMoon size={iconSize} /> : selected && <Check size={16} />}
                </span>
              ) : theme === 'app' ? (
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
  );
}
