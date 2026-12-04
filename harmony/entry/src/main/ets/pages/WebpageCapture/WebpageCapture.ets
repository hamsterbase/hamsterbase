import { webview } from '@kit.ArkWeb';
import { fileIo as fs } from '@kit.CoreFileKit';
import { url, util } from '@kit.ArkTS';
import { validateHttpUrl } from '../../bridge/NativeHttp';

import { CaptureSession } from '../../bridge/CaptureSession';

function allowed(address: string): boolean {
  try { validateHttpUrl(address); return true; } catch { return false; }
}

// 按已绘制像素的透明度着色，保留 Lucide 描边内部的镂空。
function iconTint(hex: string): ColorFilter {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return new ColorFilter([
    0, 0, 0, 0, ((rgb >> 16) & 255) / 255,
    0, 0, 0, 0, ((rgb >> 8) & 255) / 255,
    0, 0, 0, 0, (rgb & 255) / 255,
    0, 0, 0, 1, 0,
  ]);
}

@Component
export struct WebpageCapture {
  session!: CaptureSession;
  private web: webview.WebviewController = new webview.WebviewController();
  @State heading: string = '';
  @State domain: string = '';
  @State progress: number = 0;
  @State ready: boolean = false;
  @State saving: boolean = false;
  @State loading: boolean = true;
  @State back: boolean = false;
  @State forward: boolean = false;

  aboutToAppear(): void {
    this.domain = url.URL.parseURL(this.session.options.url).hostname;
  }

  private update(): void {
    const address = this.web.getUrl();
    if (allowed(address)) this.domain = url.URL.parseURL(address).hostname;
    this.heading = this.web.getTitle();
    this.back = this.web.accessBackward();
    this.forward = this.web.accessForward();
  }

  private async save(): Promise<void> {
    const address = this.web.getUrl();
    if (!this.ready || this.saving || !allowed(address)) return;
    this.saving = true;
    this.session.saving = true;
    const title = this.web.getTitle();
    const name = '.tmp-' + util.generateRandomUUID() + '-out';
    const path = this.session.directory + '/' + name;
    try {
      const archive = await this.web.storeWebArchive(path, false);
      if (archive !== path || !(await fs.stat(path)).size) throw new Error('Archive failed');
      this.session.finish(JSON.stringify({ path: name, url: address, title }));
    } catch {
      try { if (fs.accessSync(path)) await fs.unlink(path); }
      finally { this.session.finish('{"error":"CAPTURE"}'); }
    }
  }

  @Builder
  icon(image: Resource, label: string, width: number, height: number, enabled: boolean, action: () => void) {
    Button({ type: ButtonType.Capsule }) {
      Image(image).width(label === 'stop' ? 16 : 20).height(label === 'stop' ? 16 : 20)
        .colorFilter(iconTint(this.session.options.colors['ink']))
    }.width(width).height(height).padding(0).backgroundColor(this.session.options.colors['soft'])
    .enabled(enabled && !this.saving).opacity(enabled && !this.saving ? 1 : 0.4)
    .accessibilityText(this.session.options.labels[label]).onClick(action)
  }

  build() {
    Column() {
      Row({ space: 12 }) {
        this.icon($r('app.media.capture_x'), 'cancel', 36, 36, true, () => this.session.cancel())
        Column() {
          Text(this.heading || this.domain).fontSize(15).fontWeight(FontWeight.Medium)
            .fontColor(this.session.options.colors['ink']).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.domain).fontSize(12).fontColor(this.session.options.colors['muted']).maxLines(1)
        }.layoutWeight(1)
        this.icon(this.loading ? $r('app.media.capture_square') : $r('app.media.capture_rotate_cw'),
          this.loading ? 'stop' : 'reload', 36, 36, true, () => {
            if (this.loading) this.web.stop(); else this.web.refresh();
          })
      }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 8 })
      Progress({ value: this.progress, total: 100, type: ProgressType.Linear })
        .width('100%').height(2).color(this.session.options.colors['ink']).visibility(this.loading ? Visibility.Visible : Visibility.Hidden)
      Divider().color(this.session.options.colors['line'])
      Web({ src: this.session.options.url, controller: this.web, incognitoMode: true })
        .width('100%').layoutWeight(1).enabled(!this.saving)
        .javaScriptAccess(true).domStorageAccess(true).fileAccess(false)
        .mixedMode(MixedMode.All)
        .onOverrideUrlLoading(request => !allowed(request.getRequestUrl()))
        .onPageBegin(() => { this.ready = false; this.loading = true; this.update(); })
        .onPageVisible(() => { this.ready = allowed(this.web.getUrl()); this.update(); })
        .onPageEnd(() => { this.ready = allowed(this.web.getUrl()); this.loading = false; this.update(); })
        .onTitleReceive(event => { if (event) this.heading = event.title; })
        .onProgressChange(event => { if (event) this.progress = event.newProgress; })
      Divider().color(this.session.options.colors['line'])
      Text(this.session.options.labels['hint']).fontSize(13).fontColor(this.session.options.colors['muted'])
        .textAlign(TextAlign.Center).padding({ left: 16, right: 16, top: 12 })
      Row() {
        Row() {
          this.icon($r('app.media.capture_arrow_left'), 'back', 48, 44, this.back, () => this.web.backward())
          this.icon($r('app.media.capture_arrow_right'), 'forward', 48, 44, this.forward, () => this.web.forward())
        }.borderRadius(22).backgroundColor(this.session.options.colors['soft'])
        Blank()
        Button({ type: ButtonType.Capsule }) {
          Row({ space: 8 }) {
            Image($r('app.media.capture_camera')).width(18).height(18)
              .colorFilter(iconTint(this.session.options.colors['background']))
            Text(this.session.options.labels[this.saving ? 'saving' : 'save']).fontSize(15)
              .fontWeight(FontWeight.Medium).fontColor(this.session.options.colors['background'])
          }
        }.height(44).padding({ left: 18, right: 20 }).backgroundColor(this.session.options.colors['ink'])
          .enabled(this.ready && !this.saving).opacity(this.ready && !this.saving ? 1 : 0.45).onClick(() => this.save())
      }.width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 })
    }.width('100%').height('100%').backgroundColor(this.session.options.colors['background'])
  }
}
