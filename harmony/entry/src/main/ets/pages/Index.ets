import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { webview } from '@kit.ArkWeb';
import { preferences } from '@kit.ArkData';
import { HarmonyHost } from '../bridge/HarmonyHost';
import { APP_ORIGIN, BRIDGE_PERMISSION, BundledWeb } from '../web/BundledWeb';
import { CaptureOptions, CaptureSession } from '../bridge/CaptureSession';
import { WebpageCapture } from './WebpageCapture/WebpageCapture';

@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private context: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext;
  private appearance: preferences.Preferences | undefined = this.openAppearancePreferences();
  @State private startupTheme: string = (this.appearance?.getSync('startupTheme', '') ?? '') as string;
  @State private lightBackground?: boolean =
    this.startupTheme === 'light' ? true : this.startupTheme === 'dark' ? false : undefined;
  @State private capture?: CaptureSession = undefined;
  private host: HarmonyHost = new HarmonyHost(this.context, (options: CaptureOptions) => {
    if (this.capture) return Promise.reject(new Error('Capture already active'));
    return new Promise<string>(resolve => {
      this.capture = new CaptureSession(options, this.context.filesDir + '/hamsterbase', result => {
        this.capture = undefined;
        resolve(result);
      });
    });
  }, (theme, lightBackground) => this.setStartupTheme(theme, lightBackground));
  private bundle: BundledWeb = new BundledWeb(this.context.resourceManager);
  private attached: boolean = false;

  private openAppearancePreferences(): preferences.Preferences | undefined {
    try {
      return preferences.getPreferencesSync(this.context, { name: 'appearance' });
    } catch {
      return undefined;
    }
  }

  private applySystemBars(lightBackground: boolean): void {
    const contentColor = lightBackground ? '#E5000000' : '#E5FFFFFF';
    window.getLastWindow(this.context).then((mainWindow) =>
      mainWindow.setWindowSystemBarProperties({
        statusBarContentColor: contentColor,
        navigationBarContentColor: contentColor,
      })
    ).catch(() => {});
  }

  private async setStartupTheme(theme?: string, lightBackground?: boolean): Promise<void> {
    if (lightBackground !== undefined && this.lightBackground !== lightBackground) {
      this.lightBackground = lightBackground;
      this.applySystemBars(lightBackground);
    }
    const value = theme ?? '';
    if (this.startupTheme === value) return;
    this.startupTheme = value;
    this.appearance?.putSync('startupTheme', value);
    await this.appearance?.flush();
  }

  aboutToAppear(): void {
    webview.WebviewController.setWebDebuggingAccess(this.context.applicationInfo.debug);
    if (this.lightBackground !== undefined) {
      this.applySystemBars(this.lightBackground);
    }
  }

  onPageShow(): void {
    if (this.attached) this.controller.runJavaScript("window.dispatchEvent(new Event('hamsterbase-foreground'))").catch(() => {});
  }

  onPageHide(): void {
    if (this.attached) this.controller.runJavaScript("window.dispatchEvent(new Event('hamsterbase-background'))").catch(() => {});
  }

  onBackPress(): boolean {
    if (this.capture) { this.capture.cancel(); return true; }
    if (!this.attached) return false;
    this.controller.runJavaScript("window.dispatchEvent(new Event('hamsterbase-back', { cancelable: true }))")
      .then((unhandled: string) => {
        if (unhandled !== 'false') this.context.moveAbilityToBackground();
      }).catch(() => this.context.moveAbilityToBackground());
    return true;
  }

  aboutToDisappear(): void {
    if (this.attached) this.controller.deleteJavaScriptRegister('HamsterBaseHarmony');
    this.attached = false;
    this.host.close();
  }

  private async requestCamera(request: PermissionRequest): Promise<void> {
    const origin = request.getOrigin();
    const resources = request.getAccessibleResource();
    if ((origin !== APP_ORIGIN && origin !== APP_ORIGIN + '/') ||
      resources.length !== 1 || resources[0] !== 'TYPE_VIDEO_CAPTURE') {
      request.deny();
      return;
    }
    try {
      const result = await abilityAccessCtrl.createAtManager()
        .requestPermissionsFromUser(this.context, ['ohos.permission.CAMERA']);
      if (result.authResults[0] === 0) request.grant(resources);
      else request.deny();
    } catch {
      request.deny();
    }
  }

  build() {
    Stack() {
      Web({ src: APP_ORIGIN + '/', controller: this.controller })
        .width('100%')
        .height('100%')
        .backgroundColor(this.lightBackground === false ? $r('app.color.canvas_dark') :
          this.lightBackground === true ? $r('app.color.canvas_light') : $r('app.color.start_window_background'))
        .expandSafeArea([SafeAreaType.SYSTEM, SafeAreaType.CUTOUT],
          [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM, SafeAreaEdge.START, SafeAreaEdge.END])
        .visibility(this.capture ? Visibility.Hidden : Visibility.Visible)
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(false)
        .javaScriptProxy({ object: this.host, name: 'HamsterBaseHarmony', methodList: ['invoke'],
          controller: this.controller, permission: BRIDGE_PERMISSION })
        .onControllerAttached(() => { this.attached = true; })
        .onInterceptRequest((event) => this.bundle.intercept(event!.request)!)
        .onOverrideUrlLoading((request) => request.isMainFrame() && !request.getRequestUrl().startsWith(APP_ORIGIN + '/'))
        .onPermissionRequest((event) => {
          if (event) this.requestCamera(event.request);
        })
      if (this.capture) {
        WebpageCapture({ session: this.capture })
      }
    }
  }
}
