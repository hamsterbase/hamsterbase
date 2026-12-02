import { useLibraryInitialization } from '@/apps/web/initialization/view/shared/hooks/useLibraryInitialization';
import { EmptySetup } from '@/apps/web/initialization/view/pages/Setup/IndexPage/components/EmptySetup/EmptySetup';
import { LibrarySetup } from '@/apps/web/initialization/view/pages/Setup/IndexPage/components/LibrarySetup/LibrarySetup';

/** Desktop Setup 页负责资料库管理入口的状态与交互。 */
export function IndexPage() {
  const library = useLibraryInitialization();

  return library.libraries.length === 0 ? (
    <EmptySetup library={library} />
  ) : (
    <LibrarySetup library={library} />
  );
}
