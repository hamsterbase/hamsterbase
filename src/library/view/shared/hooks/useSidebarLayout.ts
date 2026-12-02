import { localize } from '@/base/locales/nls';
import { createContext, useContext } from 'react';

type SidebarLayoutContextValue = {
  expanded: boolean;
  sidebarId: string;
  toggleExpanded: () => void;
};

export const SidebarLayoutContext = createContext<SidebarLayoutContextValue | null>(null);

export function useSidebarLayout() {
  const context = useContext(SidebarLayoutContext);
  if (!context) throw new Error(localize('layout.contextRequired'));
  return context;
}
