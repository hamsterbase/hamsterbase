import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';

export function languageName(code: string) {
  if (code === 'app') return localize('translation.appLanguage');
  return new Intl.DisplayNames([getCurrentLocale()], { type: 'language' }).of(code) ?? code;
}

const appLocaleToTranslationTarget = {
  'en-US': 'en',
  'zh-CN': 'zh-CN',
  'de-DE': 'de',
  'ja-JP': 'ja',
} as const;

export function resolveTranslationTarget(target: string) {
  if (target !== 'app') return target;
  return appLocaleToTranslationTarget[getCurrentLocale()];
}
