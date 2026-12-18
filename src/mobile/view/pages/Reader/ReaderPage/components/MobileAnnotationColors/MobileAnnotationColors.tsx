import { Check } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import {
  webpageAnnotationColors,
  type WebpageAnnotationColor,
} from '@/base/webpage-annotations/webpageAnnotations';
import './mobileAnnotationColors.css';

export function MobileAnnotationColors({
  value,
  disabled,
  onChange,
}: {
  readonly value?: WebpageAnnotationColor;
  readonly disabled: boolean;
  readonly onChange: (color: WebpageAnnotationColor) => void;
}) {
  return (
    <div className="m-annotation-colors" role="group" aria-label={localize('annotation.color')}>
      {webpageAnnotationColors.map((color) => (
        <button
          key={color}
          type="button"
          className="m-annotation-color"
          data-annotation-color={color}
          aria-label={localize(`annotation.color.${color}`)}
          aria-pressed={value && value === color}
          disabled={disabled}
          onClick={() => onChange(color)}
        >
          <span className="m-annotation-swatch">
            {value === color ? <Check aria-hidden size={14} strokeWidth={2.2} /> : null}
          </span>
        </button>
      ))}
    </div>
  );
}
