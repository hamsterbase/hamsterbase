import { common } from '@kit.AbilityKit';
import { batteryInfo, pasteboard } from '@kit.BasicServicesKit';
import { NativeHttp, HttpOptions, validateHttpUrl } from './NativeHttp';
import { PrivateFiles, FilePart } from './PrivateFiles';
import { LocalSearch } from './LocalSearch';
import { fetchTitle } from './WebpageMetadata';
import type { CaptureOptions } from './CaptureSession';

interface HostOptions extends FilePart {
  id: string;
  libraryId: string;
  op: string;
  input: string;
  text: string;
  source: string;
  destination: string;
  url: string;
  lightBackground?: boolean;
  themePreference?: string;
}

/** ArkWeb 的同步方法表可以返回 Promise；JSON 只传普通值，二进制走有界分段。 */
export class HarmonyHost {
  private readonly files: PrivateFiles;
  private readonly http: NativeHttp;

  private readonly context: common.UIAbilityContext;

  private readonly search: LocalSearch;
  private readonly capture: (options: CaptureOptions) => Promise<string>;
  private readonly setStartupTheme: (theme?: string, lightBackground?: boolean) => Promise<void>;

  constructor(
    context: common.UIAbilityContext,
    capture: (options: CaptureOptions) => Promise<string>,
    setStartupTheme: (theme?: string, lightBackground?: boolean) => Promise<void>,
  ) {
    this.capture = capture;
    this.setStartupTheme = setStartupTheme;
    this.search = new LocalSearch(context);
    this.context = context;
    this.files = new PrivateFiles(context.filesDir + '/hamsterbase');
    this.http = new NativeHttp(this.files.root);
  }

  async invoke(method: string, payload: string): Promise<string> {
    try {
      if (method === 'request') return await this.http.send(JSON.parse(payload) as HttpOptions);
      const args = JSON.parse(payload) as HostOptions;
      switch (method) {
        case 'searchIndex':
          return await this.search.run(args.libraryId, args.op, args.input);
        case 'copyText':
          await pasteboard.getSystemPasteboard().setData(
            pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, args.text),
          );
          break;
        case 'fetchUrlMetadata':
          return JSON.stringify({ title: await fetchTitle(args.url) });
        case 'captureWebpage':
          validateHttpUrl(args.url);
          return await this.capture(JSON.parse(payload) as CaptureOptions);
        case 'info':
          return JSON.stringify({ debug: this.context.applicationInfo.debug });
        case 'readBatteryLevel':
          return JSON.stringify({ percent: batteryInfo.batterySOC });
        case 'setStartupTheme':
          await this.setStartupTheme(args.themePreference, args.lightBackground);
          break;
        case 'readFile':
          return JSON.stringify(await this.files.readPart(args));
        case 'writeFile':
          return JSON.stringify(await this.files.writePart(args));
        case 'closeFile':
          await this.files.close(args.handle!);
          break;
        case 'rename':
          await this.files.rename(args.source, args.destination);
          break;
        case 'remove':
          await this.files.remove(args.path!);
          break;
        case 'readdir':
          return JSON.stringify({ entries: await this.files.readdir(args.path!) });
        case 'size':
          return JSON.stringify({ bytes: await this.files.size(args.path!) });
        case 'removeTree':
          await this.files.removeTree(args.path!);
          break;
        case 'cleanTemporaryFiles':
          await this.files.cleanTemporaryFiles();
          break;
        case 'abort':
          this.http.abort(args.id);
          break;
        case 'openExternal':
          validateHttpUrl(args.url);
          await this.context.startAbility({ action: 'ohos.want.action.viewData', uri: args.url,
            entities: ['entity.system.browsable'] });
          break;
        case 'minimize':
          await this.context.moveAbilityToBackground();
          break;
        default:
          throw new Error('Unknown bridge method');
      }
      return '{}';
    } catch {
      return '{"error":"HOST"}';
    }
  }

  async close(): Promise<void> {
    this.http.cancelAll();
    await this.files.closeAll();
  }
}
