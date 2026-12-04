import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import { deviceInfo, pasteboard } from '@kit.BasicServicesKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';

export class Clipboard {
  private board = pasteboard.getSystemPasteboard();
  private requesting?: Promise<boolean>;
  private context: common.UIAbilityContext;

  constructor(context: common.UIAbilityContext) { this.context = context; }

  private async authorized(): Promise<boolean> {
    const manager = abilityAccessCtrl.createAtManager();
    const permission = 'ohos.permission.READ_PASTEBOARD';
    if (manager.checkAccessTokenSync(this.context.applicationInfo.accessTokenId, permission) === 0) return true;
    if (!this.requesting) {
      this.requesting = manager.requestPermissionsFromUser(this.context, [permission])
        .then(result => result.authResults[0] === 0).finally(() => { this.requesting = undefined; });
    }
    return this.requesting;
  }

  // API 12 没有变更计数，只持久化文本摘要，不保存原文。
  private changeCount(): string | undefined {
    return deviceInfo.sdkApiVersion >= 18 ? String(this.board.getChangeCount()) : undefined;
  }

  private async digest(text: string): Promise<string> {
    const md = cryptoFramework.createMd('SHA256');
    await md.update({ data: new util.TextEncoder().encodeInto(text) });
    return new util.Base64Helper().encodeToStringSync((await md.digest()).data);
  }

  async read(previous: string, manual: boolean): Promise<string> {
    if (!await this.authorized()) throw new Error('Clipboard permission denied');
    const count = this.changeCount();
    if (!manual && count !== undefined && count === previous) return '{}';
    const data = await this.board.getData();
    if (count !== this.changeCount()) return '{}';
    const text = data.getPrimaryText() || data.getPrimaryUri() || '';
    const token = count ?? await this.digest(text);
    return !manual && token === previous ? '{}' : JSON.stringify({ token, text });
  }

  async copy(text: string): Promise<string> {
    await this.board.setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text));
    return JSON.stringify({ token: this.changeCount() ?? await this.digest(text) });
  }
}
