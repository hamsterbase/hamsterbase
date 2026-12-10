import { ILegacyFolderImportService } from '@/platform/legacy-folder-import/common/legacyFolderImportService';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { DesktopLegacyFolderImportController } from './components/DesktopLegacyFolderImportController';

export async function openDesktopLegacyFolderImportDialog(
  instantiationService: IInstantiationService,
): Promise<void> {
  const service = instantiationService.invokeFunction((accessor) =>
    accessor.get(ILegacyFolderImportService),
  );
  const folder = await service.chooseFolder();
  if (!folder) return;
  DesktopLegacyFolderImportController.create(instantiationService, folder);
}
