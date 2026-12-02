import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';

/**
 * 启动阶段（参考 VS Code 的 WorkbenchPhase）：
 * - blockStartup：首屏渲染前必须完成，如恢复会话；
 * - afterRestored：首屏渲染后立即执行，如开始同步；
 * - eventually：空闲时执行。
 */
export type StartupPhase = 'blockStartup' | 'afterRestored' | 'eventually';

/** 启动期 contribution；需要异步准备时通过 ready 告知装配层。 */
export interface StartupContribution {
  readonly ready?: Promise<void>;
}

// oxlint-disable-next-line typescript/no-explicit-any -- 构造参数由依赖注入提供。
type ContributionCtor = new (...args: any[]) => object;

/** 一次页面加载内的 contribution 清单，由装配层按阶段实例化。 */
export class ContributionRegistry {
  private readonly entries: {
    readonly phase: StartupPhase;
    readonly create: (services: IInstantiationService) => object;
  }[] = [];

  register(phase: StartupPhase, ctor: ContributionCtor): void {
    this.registerFactory(phase, (services) => services.createInstance(ctor));
  }

  /** 需要 App 提供的能力时，装配入口在工厂中绑定它们。 */
  registerFactory(phase: StartupPhase, create: (services: IInstantiationService) => object): void {
    this.entries.push({ phase, create });
  }

  async start(phase: StartupPhase, instantiationService: IInstantiationService): Promise<void> {
    for (const entry of this.entries) {
      if (entry.phase !== phase) continue;
      const contribution: StartupContribution = entry.create(instantiationService);
      await contribution.ready;
    }
  }
}
