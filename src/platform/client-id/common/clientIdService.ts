import { createDecorator } from '@hamsterbase/foundation/instantiation';

/** 当前浏览器或应用实例的匿名随机标识，供阅读进度等跨端功能区分写入来源，不进入访问统计。 */
export interface ClientIdService {
  readonly _serviceBrand: undefined;
  readonly clientId: string;
}

export const IClientIdService = createDecorator<ClientIdService>('hamsterbase.clientId');
