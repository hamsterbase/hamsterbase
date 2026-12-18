import { TagPicker } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { useWebpageState } from '@/library/view/shared/hooks/useWebpageState';

export function WebpageTags({ tags }: { readonly tags: readonly string[] }) {
  const { webpageService, webpageState } = useWebpageState();
  const counts = new Map<string, number>();
  for (const item of webpageState.items) {
    for (const tag of new Set(item.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  for (const tag of tags) if (!counts.has(tag)) counts.set(tag, 1);
  const options = [...counts.keys()].sort(
    (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b),
  );

  return (
    <TagPicker
      className="hb-webpage-tags"
      popoverClassName="hb-tag-menu"
      value={tags}
      options={options}
      onAdd={(tag) => webpageService.addTag(tag)}
      onRemove={(tag) => webpageService.removeTag(tag)}
      formatError={errorMessage}
      addLabel={localize('library.addTag')}
      editTagLabel={(tag) => localize('library.editTagsWithName', { tag })}
      searchPlaceholder={localize('library.searchTags')}
      searchLabel={localize('library.tagName')}
      listLabel={localize('library.webpageTags')}
      createLabel={localize('library.createTag')}
      emptyText={localize('library.tagSearchHint')}
    />
  );
}
