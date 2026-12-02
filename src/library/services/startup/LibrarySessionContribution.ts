import { localize } from '@/base/locales/nls';
import { createMemoryStorageConnection } from '@/core/storageConnection';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import type { StartupContribution } from '@/library/workbench/contributions/ContributionRegistry';
import { ILibraryLaunch, type LibraryLaunch } from './libraryLaunch';

/** 首屏前恢复 library 会话；体验模式创建内存 library。 */
export class LibrarySessionContribution implements StartupContribution {
  readonly ready: Promise<void>;

  constructor(
    @ILibraryLaunch launch: LibraryLaunch,
    @ILibraryService libraryService: LibraryService,
  ) {
    this.ready =
      launch.mode === 'normal'
        ? libraryService.openLibrary(launch.library).then(() => undefined)
        : libraryService
            .createLibrary({
              name: localize('experience.libraryName'),
              storage: createMemoryStorageConnection({
                displayName: localize('experience.title'),
              }),
            })
            .then(() => undefined);
  }
}
