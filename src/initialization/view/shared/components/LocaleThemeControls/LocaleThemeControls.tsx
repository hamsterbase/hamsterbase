import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IconButton } from '@hamsterbase/ui';
import { Languages, Moon, Sun } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';

export function LocaleThemeControls() {
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeTheme);
  const { theme, locale } = preferences;
  return (
    <div className={onboardingStyles.HeaderActions}>
      <IconButton
        variant="ghost"
        size="lg"
        title={localize('common.language')}
        aria-label={localize('common.language')}
        data-testid={desktopInitializationTestIds.languageToggle}
        onClick={() => preferences.setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
      >
        <Languages size={15} strokeWidth={1.7} />
      </IconButton>
      <IconButton
        variant="ghost"
        size="lg"
        title={localize('common.theme')}
        aria-label={localize('common.theme')}
        data-testid={desktopInitializationTestIds.themeToggle}
        onClick={() => preferences.setTheme(theme === 'light' ? 'dark' : 'light')}
      >
        {theme === 'light' ? (
          <Moon size={15} strokeWidth={1.7} />
        ) : (
          <Sun size={15} strokeWidth={1.7} />
        )}
      </IconButton>
    </div>
  );
}
