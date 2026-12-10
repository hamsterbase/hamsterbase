import { ISynapseService } from '@/services/synapse/common/synapseService';
import { useService } from '@/base/react/useService';
import { Button, SettingsGroup, Stack } from '@hamsterbase/ui';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { formatBytes } from '@/base/utils/formatBytes';
import { useDesktopHamsterbaseImportDialog } from '@/library/view/overlays/DesktopHamsterbaseImportDialog/useDesktopHamsterbaseImportDialog';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useLibraryState } from '@/library/view/shared/hooks/useLibraryState';
import { useWebpageState } from '@/library/view/shared/hooks/useWebpageState';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';

export function LibraryPage({
  storageSettings,
  cacheDescription,
}: {
  storageSettings: ReactNode;
  cacheDescription?: string;
}) {
  const synapse = useService(ISynapseService);
  const webImport = useService(IWebImportHost);
  const openHamsterbaseImport = useDesktopHamsterbaseImportDialog();
  const { libraryState } = useLibraryState();
  const { webpageState } = useWebpageState();
  const locale = getCurrentLocale();
  const current = libraryState.current;
  const { items, phase } = webpageState;
  let catalogStatus: string | undefined;
  if (phase === 'loading') catalogStatus = localize('settings.libraryStatsLoading');
  if (phase === 'error') catalogStatus = localize('settings.libraryStatsUnavailable');
  const snapshotBytes = useMemo(
    () => items.reduce((sum, { size }) => sum + (Number.isFinite(size) && size > 0 ? size : 0), 0),
    [items],
  );
  const [cache, setCache] = useState<{ bytes?: number; error?: string }>();
  const attachCacheValue = useCallback(
    (element: HTMLSpanElement | null) => {
      if (!element || !cacheDescription) return;
      const controller = new AbortController();
      const { signal } = controller;
      setCache(undefined);
      void synapse.estimateLocalCacheBytes(signal).then(
        (bytes) => {
          if (!signal.aborted) setCache({ bytes });
        },
        (cause: unknown) => {
          if (!signal.aborted) setCache({ error: errorMessage(cause) });
        },
      );
      return () => controller.abort();
    },
    [cacheDescription, synapse],
  );
  const cacheLoading = cacheDescription !== undefined && cache === undefined;
  const cacheBytes = cache?.bytes;

  return (
    <>
      <header className={settingsStyles.PageHeader}>
        <h1 className={settingsStyles.Title}>{localize('settings.libraryOverview')}</h1>
      </header>
      {current ? (
        <Stack gap="settings-group">
          <SettingsGroup
            title={localize('settings.library')}
            items={[
              {
                id: 'name',
                type: 'label',
                title: localize('settings.libraryName'),
                variant: 'strong',
                value: current.name || localize('library.title'),
              },
            ]}
          />
          {storageSettings}
          {!webImport.native ? (
            <SettingsGroup
              title={localize('hamsterbaseImport.section')}
              items={[
                {
                  id: 'hamsterbase-import',
                  type: 'custom',
                  title: localize('hamsterbaseImport.entryTitle'),
                  description: localize('hamsterbaseImport.entryDescription'),
                  control: (
                    <Button
                      size="sm"
                      variant="secondary"
                      data-testid={desktopTestIds.hamsterbaseImportOpen}
                      onClick={openHamsterbaseImport}
                    >
                      {localize('hamsterbaseImport.openButton')}
                    </Button>
                  ),
                },
              ]}
            />
          ) : null}
          <SettingsGroup
            title={localize('settings.libraryStats')}
            items={[
              {
                id: 'total-pages',
                type: 'label',
                title: localize('settings.libraryTotalPages'),
                variant: 'strong',
                value: catalogStatus ?? localize('library.documentCount', { count: items.length }),
              },
              {
                id: 'snapshot-size',
                type: 'label',
                title: localize('settings.librarySnapshotSize'),
                description: localize('settings.librarySnapshotSizeDescription'),
                variant: 'strong',
                value: catalogStatus ?? formatBytes(snapshotBytes, locale),
              },
              {
                id: 'local-cache',
                type: 'label',
                title: localize('settings.libraryLocalCache'),
                description: cache?.error ? (
                  <>
                    <div>{cacheDescription}</div>
                    <p className="m-0 text-xs text-danger" role="alert">
                      {cache.error}
                    </p>
                  </>
                ) : (
                  (cacheDescription ?? localize('settings.libraryLocalCacheUnavailable'))
                ),
                variant: cacheBytes === undefined ? 'muted' : 'strong',
                value: (
                  <span ref={attachCacheValue} role={cacheLoading ? 'status' : undefined}>
                    {cacheBytes === undefined
                      ? localize(cacheLoading ? 'common.loading' : 'common.notAvailable')
                      : formatBytes(cacheBytes, locale)}
                  </span>
                ),
              },
            ]}
          />
        </Stack>
      ) : null}
    </>
  );
}
