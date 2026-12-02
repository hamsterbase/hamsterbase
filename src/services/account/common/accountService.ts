import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export interface CloudAccount {
  readonly account: string;
  /** 登录接口只返回会话，首次取得账户资料后才有 ID。 */
  readonly accountId: string | null;
  readonly allProductsUnlocked: boolean;
}

export type AccountAction = 'login' | 'register';

export interface AccountService {
  readonly _serviceBrand: undefined;
  readonly account: CloudAccount | undefined;
  readonly onDidChange: Event<void>;
  authenticate(action: AccountAction, email: string, password: string): Promise<void>;
  refresh(): Promise<void>;
  logout(): Promise<void>;
}

export const IAccountService = createDecorator<AccountService>('hamsterbase.accountService');
