import { app, autoUpdater as squirrel } from 'electron';
import updater, { type AppUpdater as UpdateClient } from 'electron-updater';
import { load } from 'js-yaml';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import type { AppUpdateState, UpdateStage } from '@/platform/app-update/common/appUpdateService';
import { missing, readJson, writeJson } from '@hamsterbase/library/node';

const startupDelay = 30_000;
const checkInterval = 6 * 60 * 60 * 1000;
const feedSchema = z.object({ provider: z.literal('generic'), url: z.string() });

export class AppUpdater {
  private client?: UpdateClient;
  private timer?: NodeJS.Timeout;
  private readonly preferenceFile = path.join(
    app.getPath('userData'),
    'automatic-update-checks.json',
  );
  private readonly ignoredVersionFile = path.join(
    app.getPath('userData'),
    'ignored-update-version.json',
  );
  private ignoredVersion?: string;
  private preferenceWrite: Promise<void> = Promise.resolve();
  state: AppUpdateState = {
    status: 'disabled',
    reason: 'build',
    currentVersion: app.getVersion(),
    automatic: false,
  };

  constructor(
    private readonly changed: (state: AppUpdateState, previous: AppUpdateState) => void,
    private readonly quitAfterSaving: (install: () => void) => Promise<void>,
  ) {}

  async start() {
    if (process.platform !== 'darwin' || !app.isPackaged) return;
    try {
      const config = feedSchema.parse(
        load(await readFile(path.join(process.resourcesPath, 'app-update.yml'), 'utf8')),
      );
      const url = URL.parse(config.url);
      if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
        return;
      if (!app.isInApplicationsFolder()) {
        this.setStage({ status: 'disabled', reason: 'applications' });
        return;
      }
      // 即便复制了正式版的更新配置，未签名和 ad-hoc 包也不能发起更新请求。
      await promisify(execFile)('/usr/bin/codesign', [
        '--verify',
        '-R=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
        path.resolve(process.resourcesPath, '../..'),
      ]);
      const client = updater.autoUpdater;
      client.autoDownload = false;
      client.autoInstallOnAppQuit = false;
      // 静态源不使用灰度发布，无需向 CDN 发送 updater 的持久化设备标识。
      client.requestHeaders = { 'x-user-staging-id': '' };
      client.setFeedURL({ provider: 'generic', url: url.href, useMultipleRangeRequest: false });
      client.on('download-progress', ({ percent }) => {
        const current = this.state;
        const rounded = Math.max(0, Math.min(100, Math.round(percent)));
        if (current.status === 'downloading' && rounded !== current.percent)
          this.setStage({ status: 'downloading', version: current.version, percent: rounded });
      });
      const [automatic, ignored] = await Promise.all([
        readJson(this.preferenceFile).then(
          (value) => value === true,
          (error) => {
            if (!missing(error)) console.error(error);
            return missing(error);
          },
        ),
        readJson(this.ignoredVersionFile).catch((error) => {
          if (!missing(error)) console.error(error);
        }),
      ]);
      if (typeof ignored === 'string') this.ignoredVersion = ignored;
      this.client = client;
      this.setStage({ status: 'idle' }, automatic);
      this.schedule(startupDelay);
    } catch (error) {
      if (!missing(error)) console.error(error);
    }
  }

  private setStage(stage: UpdateStage, automatic = this.state.automatic) {
    const previous = this.state;
    this.state = { ...stage, currentVersion: previous.currentVersion, automatic };
    this.changed(this.state, previous);
  }

  private schedule(delay: number) {
    clearTimeout(this.timer);
    if (!this.state.automatic) return;
    this.timer = setTimeout(() => {
      void this.check(false);
      this.schedule(checkInterval);
    }, delay);
    this.timer.unref();
  }

  setAutomatic(enabled: boolean) {
    this.preferenceWrite = this.preferenceWrite
      .catch(() => undefined)
      .then(async () => {
        if (typeof enabled !== 'boolean')
          throw new TypeError(localize('updates.invalidPreference'));
        if (!this.client || enabled === this.state.automatic) return;
        await writeJson(this.preferenceFile, enabled);
        this.setStage(this.state, enabled);
        this.schedule(startupDelay);
      });
    return this.preferenceWrite;
  }

  private fail(error: unknown, retry?: { status: 'available' | 'downloaded'; version: string }) {
    console.error(error);
    const message = errorMessage(error).split('\n')[0]!.slice(0, 300);
    this.setStage(retry ? { ...retry, error: message } : { status: 'error', message });
  }

  async check(manual = true) {
    const previous = this.state;
    if (!this.client || !['idle', 'not-available', 'error', 'available'].includes(previous.status))
      return;
    // 已有新版提醒时在后台静默复查，检查失败也保留提醒。
    const silent = !manual && previous.status === 'available';
    if (!silent) this.setStage({ status: 'checking' });
    try {
      const result = await this.client.checkForUpdates();
      // 复查期间用户可能已经安装、忽略或手动检查。
      if (silent && this.state.status !== 'available') return;
      if (result?.isUpdateAvailable) {
        const version = result.updateInfo.version;
        // 手动检查仍可找回已忽略的版本。
        this.setStage(
          !manual && version === this.ignoredVersion
            ? { status: 'idle' }
            : { status: 'available', version },
        );
      } else {
        this.setStage({ status: manual ? 'not-available' : 'idle' });
      }
    } catch (error) {
      if (silent) console.error(error);
      else
        this.fail(
          error,
          previous.status === 'available'
            ? { status: 'available', version: previous.version }
            : undefined,
        );
    }
  }

  ignore(version: string) {
    this.preferenceWrite = this.preferenceWrite
      .catch(() => undefined)
      .then(async () => {
        if (this.state.status !== 'available' || this.state.version !== version) return;
        await writeJson(this.ignoredVersionFile, version);
        this.ignoredVersion = version;
        // 保存期间其他窗口可能已经开始安装或发现了下一版。
        if (this.state.status === 'available' && this.state.version === version)
          this.setStage({ status: 'idle' });
      });
    return this.preferenceWrite;
  }

  async download() {
    if (!this.client || this.state.status !== 'available') return;
    const { version } = this.state;
    this.setStage({ status: 'downloading', version, percent: 0 });
    try {
      await this.client.downloadUpdate();
      this.setStage({ status: 'downloaded', version });
    } catch (error) {
      this.fail(error, { status: 'available', version });
    }
  }

  async install() {
    const client = this.client;
    if (!client || this.state.status !== 'downloaded') return;
    const { version } = this.state;
    this.setStage({ status: 'installing', version });
    try {
      // 原生签名校验可能失败，等 Squirrel 从本地代理接收并验证 ZIP 后再关闭资料库。
      const controller = new AbortController();
      const options = { signal: controller.signal };
      try {
        await Promise.all([
          Promise.race([
            once(squirrel, 'update-downloaded', options),
            once(squirrel, 'update-not-available', options).then(() => {
              throw new Error(localize('updates.stagingFailed'));
            }),
          ]),
          Promise.resolve().then(() => squirrel.checkForUpdates()),
        ]);
      } finally {
        controller.abort();
      }
      await this.quitAfterSaving(() => client.quitAndInstall());
    } catch (error) {
      this.fail(error, { status: 'downloaded', version });
    }
  }
}
