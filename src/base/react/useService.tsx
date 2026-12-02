import { localize } from '@/base/locales/nls';
import type {
  IInstantiationService,
  ServiceIdentifier,
} from '@hamsterbase/foundation/instantiation';
import { createContext, type ReactNode, useContext } from 'react';

const ServiceContext = createContext<IInstantiationService | null>(null);

export function ServiceProvider({
  instantiationService,
  children,
}: {
  instantiationService: IInstantiationService;
  children: ReactNode;
}) {
  return <ServiceContext.Provider value={instantiationService}>{children}</ServiceContext.Provider>;
}

export function useService<T>(identifier: ServiceIdentifier<T>): T {
  const instantiationService = useContext(ServiceContext);
  if (!instantiationService) {
    throw new Error(localize('error.serviceProviderNotMounted', { provider: 'ServiceProvider' }));
  }
  return instantiationService.invokeFunction((accessor) => accessor.get(identifier));
}
