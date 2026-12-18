import { languageOptions } from '@/base/locales/common/locale';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IconButton, Menu } from '@hamsterbase-modules/ui';
import { BookOpen, Check, Languages, Monitor, Moon, Sun } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';

export function LocaleThemeControls() {
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeTheme);
  const { theme, themePreference, locale } = preferences;
  const themeOptions = [
    { value: 'system', label: localize('common.themeSystem'), icon: Monitor },
    { value: 'light', label: localize('common.light'), icon: Sun },
    { value: 'dark', label: localize('common.dark'), icon: Moon },
    { value: 'eink', label: localize('common.themeEink'), icon: BookOpen },
  ] as const;

  const currentThemeIcon =
    theme === 'dark' ? (
      <Sun size={15} strokeWidth={1.7} />
    ) : theme === 'eink' ? (
      <BookOpen size={15} strokeWidth={1.7} />
    ) : (
      <Moon size={15} strokeWidth={1.7} />
    );

  return (
    <div className={onboardingStyles.HeaderActions}>
      <Menu
        align="end"
        size="small"
        items={languageOptions.map((option) => ({
          id: option.value,
          label: option.label,
          icon:
            option.value === locale ? (
              <Check size={14} strokeWidth={1.8} />
            ) : (
              <span className="inline-block size-3.5" aria-hidden />
            ),
          onSelect: () => {
            if (option.value !== locale) preferences.setLocale(option.value);
          },
        }))}
      >
        <IconButton
          variant="ghost"
          size="lg"
          title={localize('common.language')}
          aria-label={localize('common.language')}
          data-testid={desktopInitializationTestIds.languageToggle}
        >
          <Languages size={15} strokeWidth={1.7} />
        </IconButton>
      </Menu>
      <Menu
        align="end"
        size="small"
        items={themeOptions.map((option) => ({
          id: option.value,
          label: option.label,
          icon:
            option.value === themePreference ? (
              <Check size={14} strokeWidth={1.8} />
            ) : (
              <option.icon size={14} strokeWidth={1.7} />
            ),
          onSelect: () => preferences.setTheme(option.value),
        }))}
      >
        <IconButton
          variant="ghost"
          size="lg"
          title={localize('common.theme')}
          aria-label={localize('common.theme')}
          data-testid={desktopInitializationTestIds.themeToggle}
        >
          {currentThemeIcon}
        </IconButton>
      </Menu>
    </div>
  );
}
