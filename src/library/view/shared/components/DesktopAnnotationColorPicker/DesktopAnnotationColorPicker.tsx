import { webpageAnnotationColors, type WebpageAnnotationColor } from '@hamsterbase/domain';
import { Check } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';

export function DesktopAnnotationColorPicker({
  disabled = false,
  showShortcut = true,
  value,
  testIdPrefix,
  onChange,
}: {
  readonly disabled?: boolean;
  readonly showShortcut?: boolean;
  readonly testIdPrefix?: string;
  readonly value?: WebpageAnnotationColor;
  readonly onChange: (color: WebpageAnnotationColor) => void;
}) {
  return (
    <div aria-label={localize('annotation.color')} className={annotationStyles.ColorPicker}>
      {webpageAnnotationColors.map((color) => (
        <button
          aria-label={localize(`annotation.color.${color}`)}
          aria-pressed={value === color}
          className={annotationStyles.ColorButton}
          disabled={disabled}
          key={color}
          data-testid={testIdPrefix && testIdPrefix + color}
          title={`${localize(`annotation.color.${color}`)}${showShortcut && value === color ? ' (H)' : ''}`}
          type="button"
          onClick={() => onChange(color)}
        >
          <span
            className={cx(
              annotationStyles.ColorSwatch,
              annotationStyles.CardColor[color],
              annotationStyles.Color[color],
            )}
          >
            {value === color ? (
              <Check
                aria-hidden
                className={cx(annotationStyles.ColorCheck, annotationStyles.ColorCheckTone[color])}
                strokeWidth={2}
              />
            ) : null}
          </span>
        </button>
      ))}
    </div>
  );
}
