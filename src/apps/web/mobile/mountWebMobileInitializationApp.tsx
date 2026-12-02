import { mountMobileInitializationApp } from '@/mobile/mountMobileInitializationApp';
import type { BrowserLaunchService } from '../services/BrowserLaunchService';
import { registerWebMobileInitializationServices } from './registerWebMobileInitializationServices';

export function mountWebMobileInitializationApp(
  element: HTMLElement,
  host: BrowserLaunchService,
): void {
  const services = registerWebMobileInitializationServices(host);
  mountMobileInitializationApp(element, services);
}
