import { SettingsGroup } from '@hamsterbase/ui/mobile';
import { Navigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';

import './importSettingsPage.css';

/** 移动端导入二级页：原生 App 的剪贴板链接识别开关。 */
export function ImportSettingsPage() {
  const imports = useService(IWebImportHost);
  useWatchEvent(imports.onDidChange);
  if (!imports.native) return <Navigate replace to={MOBILE_SETTINGS_PATH} />;

  return (
    <main className="m-page" data-testid="mobile-import-settings-page">
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('import.section')}</h1>
      </div>

      <section className="m-section" data-testid="clipboard-settings">
        <SettingsGroup
          items={[
            {
              id: 'clipboard',
              type: 'switch',
              title: localize('import.clipboardSetting'),
              description: localize('import.clipboardHint'),
              checked: imports.enabled,
              'data-testid': 'clipboard-enabled',
              onChange: (checked) => imports.setEnabled(checked),
            },
          ]}
        />
        {imports.enabled && imports.native.platform === 'ios' && (
          <p className="m-import-setting-footnote">{localize('import.iosPasteHint')}</p>
        )}
      </section>
    </main>
  );
}
