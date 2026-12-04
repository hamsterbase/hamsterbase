import { currentBrowserTheme } from '@/base/browser/browserPreferences';
import { localize } from '@/base/locales/nls';
import type { MobileBridgeFiles } from './MobileBridgeFiles';

export type CaptureColors = Record<'background' | 'soft' | 'ink' | 'muted' | 'line', string>;
export interface CaptureOptions {
  url: string;
  dark: boolean;
  colors: CaptureColors;
  labels: Record<string, string>;
}
export interface CaptureResult {
  path?: string;
  url: string;
  title: string;
}

/** 读取当前主题色。构建会压缩 CSS 色值，经 canvas 统一为原生可解析的 #rrggbb。 */
function captureColors(): CaptureColors {
  const style = getComputedStyle(document.documentElement);
  const context = document.createElement('canvas').getContext('2d')!;
  const color = (token: string) => {
    context.fillStyle = style.getPropertyValue(token);
    return context.fillStyle;
  };
  return {
    background: color('--hb-canvas'),
    soft: color('--hb-soft'),
    ink: color('--hb-ink'),
    muted: color('--hb-muted'),
    line: color('--hb-line'),
  };
}

export async function captureMobileWebpage(
  url: string,
  files: MobileBridgeFiles,
  fileName: string,
  captureWebpage: (options: CaptureOptions) => Promise<CaptureResult>,
) {
  const result = await captureWebpage({
    url,
    dark: currentBrowserTheme() === 'dark',
    colors: captureColors(),
    labels: {
      cancel: localize('common.cancel'),
      updateWebView: localize('import.updateWebView'),
      captureError: localize('import.captureError'),
      save: localize('import.saveSnapshot'),
      hint: localize('import.captureHint'),
      saving: localize('upload.saving'),
      back: localize('import.back'),
      forward: localize('import.forward'),
      reload: localize('import.reload'),
      stop: localize('import.stop'),
    },
  });
  if (!result.path) return undefined;
  try {
    const bytes = await files.readFile(result.path);
    if (!bytes?.length) throw new Error(localize('mobile.incompleteRead'));
    return {
      file: new File([bytes], fileName),
      url: result.url,
      title: result.title,
    };
  } finally {
    await files.remove(result.path);
  }
}
