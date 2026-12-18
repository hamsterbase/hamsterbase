import { settle } from './scheduler.js';
import { SyncSuspension } from './suspension.js';

type Hook = () => Promise<unknown> | void;
interface Participant {
  /** 先由宿主完成输入和导入，再等待各参与者登记的本地写入。 */
  beforeSync?: Hook;
  flush?: Hook;
  afterSync?: Hook;
  beforeClose?: Hook;
}

/** 同一套手动同步与批次边界也可在 IPC 另一侧使用。 */
export class SyncLifecycle {
  private readonly participants = new Set<Participant>();
  readonly suspension: SyncSuspension;
  constructor(
    private readonly host: {
      sync(): Promise<void>;
      setPaused(paused: boolean, syncOnResume: boolean): Promise<void>;
      flush?(): Promise<void>;
    },
  ) {
    this.suspension = new SyncSuspension({
      setPaused: (paused, syncOnResume) => host.setPaused(paused, syncOnResume),
      flush: async () => host.flush?.(),
      flushParticipants: () => this.flushWrites(),
    });
  }

  register(participant: Participant) {
    this.participants.add(participant);
    return () => {
      this.participants.delete(participant);
    };
  }

  private notify(event: keyof Participant) {
    return settle(Array.from(this.participants, async (participant) => participant[event]?.()));
  }

  private async commit(event: 'beforeClose' | 'beforeSync') {
    try {
      await this.notify(event);
    } finally {
      await this.flushWrites();
    }
  }

  flushWrites() {
    return this.notify('flush');
  }

  flush() {
    return this.commit('beforeClose');
  }

  async sync() {
    // 一个模块写入失败时仍同步其他已落盘的修改，但不能通知阅读器已成功同步。
    try {
      await this.commit('beforeSync');
    } finally {
      await this.host.sync();
    }
    await this.notify('afterSync');
  }

  batch<T>(run: () => T | Promise<T>) {
    return this.suspension.batch(run);
  }
}
