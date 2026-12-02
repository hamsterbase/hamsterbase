import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ILibraryService } from '@/services/library/common/libraryService';
import { useService } from '@/base/react/useService';

export function useLibraryState() {
  const libraryService = useService(ILibraryService);
  useWatchEvent(libraryService.onDidChange);
  const libraryState = libraryService.getState();
  return { libraryService, libraryState };
}
