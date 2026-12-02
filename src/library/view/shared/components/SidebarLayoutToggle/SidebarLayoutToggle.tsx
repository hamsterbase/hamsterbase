import { IconButton } from '@hamsterbase/ui';
import { Maximize2, Minimize2 } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useSidebarLayout } from '@/library/view/shared/hooks/useSidebarLayout';

export function SidebarLayoutToggle() {
  const { expanded, sidebarId, toggleExpanded } = useSidebarLayout();
  const label = localize(expanded ? 'layout.restore' : 'layout.expand');
  return (
    <IconButton
      variant="ghost"
      aria-label={label}
      title={label}
      aria-controls={sidebarId}
      pressed={expanded}
      onClick={toggleExpanded}
    >
      {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
    </IconButton>
  );
}
