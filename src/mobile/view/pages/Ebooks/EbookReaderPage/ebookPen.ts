import {
  displayAnnotationColor,
  type EbookAnnotationStyle,
  type WebpageAnnotationColor,
} from '@hamsterbase/domain';
import { browserLocalStorage } from '@/base/browser/browserPreferences';
import { displayAnnotationStyle } from '@/services/ebook/common/EbookReaderSession';

export interface Pen {
  readonly style: EbookAnnotationStyle;
  readonly color: WebpageAnnotationColor;
}
const PEN_KEY = 'hamsterbase.ebookPen.mobile';

export function readPen(): Pen {
  try {
    const raw = browserLocalStorage().getItem(PEN_KEY);
    if (raw) {
      const value = JSON.parse(raw);
      return {
        style: displayAnnotationStyle(value.style),
        color: displayAnnotationColor(value.color),
      };
    }
  } catch {
    // 存储不可读时沿用初始画笔。
  }
  return { style: 'underline', color: 'yellow' };
}

export function rememberPen(pen: Pen) {
  try {
    browserLocalStorage().setItem(PEN_KEY, JSON.stringify(pen));
  } catch {
    // 本机存储不可写不影响批注保存。
  }
}
