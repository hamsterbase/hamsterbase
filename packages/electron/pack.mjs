import { notarize } from '@electron/notarize';
import { Arch, build, Platform } from 'electron-builder';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    arch: { type: 'string', default: process.arch },
    release: { type: 'boolean' },
  },
});
if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(values.arch)) {
  throw new Error('请在 Mac 上打包，支持 --arch arm64 或 --arch x64。');
}

const project = path.resolve(import.meta.dirname, '../..');

async function signingOptions() {
  const contents = await readFile(path.join(project, 'electronPackEnv.json'), 'utf8').catch(
    (error) => {
      if (error.code !== 'ENOENT') throw error;
    },
  );
  let config = process.env;
  if (contents !== undefined) {
    try {
      config = JSON.parse(contents);
    } catch {
      throw new Error('公证配置文件需要有效的 JSON 对象。');
    }
  }
  const {
    CSC_NAME: identity,
    APPLE_KEYCHAIN_PROFILE,
    NOTARIZE_APPLE_ID,
    NOTARIZE_APPLE_ID_PASSWORD,
    NOTARIZE_APPLE_TEAM_ID,
  } = config ?? {};
  if (APPLE_KEYCHAIN_PROFILE)
    return { identity, credentials: { keychainProfile: APPLE_KEYCHAIN_PROFILE } };
  if (NOTARIZE_APPLE_ID && NOTARIZE_APPLE_ID_PASSWORD && NOTARIZE_APPLE_TEAM_ID) {
    return {
      identity,
      credentials: {
        appleId: NOTARIZE_APPLE_ID,
        appleIdPassword: NOTARIZE_APPLE_ID_PASSWORD,
        teamId: NOTARIZE_APPLE_TEAM_ID,
      },
    };
  }
  throw new Error(
    '正式打包需要 Apple 公证凭据。请在 electronPackEnv.json 或环境变量中配置凭据，见 README.md 的 macOS 一节。',
  );
}

async function notarizeArtifact(file, credentials) {
  console.log(`正在向 Apple 提交 ${path.basename(file)}，等待公证并装订票据。`);
  await notarize({ appPath: file, ...credentials });
  execFileSync('xcrun', ['stapler', 'validate', file], { stdio: 'inherit' });
}

const signing = values.release ? await signingOptions() : undefined;
const releaseDir = path.join(project, 'release');
await mkdir(releaseDir, { recursive: true });
const output = signing
  ? await mkdtemp(path.join(releaseDir, '.notarize-'))
  : path.join(releaseDir, 'local');

try {
  const artifacts = await build({
    projectDir: project,
    targets: Platform.MAC.createTarget('dmg', Arch[values.arch]),
    publish: 'never',
    config: {
      appId: 'com.electron.hamsterbase',
      directories: { output },
      files: ['dist-electron/**/*', 'dist/**/*', '!dist/**/*.map'],
      // 主进程的 JS 和 WASM 依赖随包分发，无需按 Electron ABI 重新编译。
      npmRebuild: false,
      extraResources: [
        {
          from: 'packages/local-search',
          to: 'local-search',
          filter: [
            'search-data/**/*',
            'licenses/**/*',
            'desktop-worker.cjs',
            'desktop/darwin-' + values.arch + '/**/*',
          ],
        },
      ],
      forceCodeSigning: Boolean(signing),
      mac: {
        category: 'public.app-category.productivity',
        icon: 'packages/electron/icon.png',
        type: 'distribution',
        identity: signing ? signing.identity : '-',
        hardenedRuntime: Boolean(signing),
        entitlements: 'packages/electron/entitlements.plist',
        entitlementsInherit: 'packages/electron/entitlements.plist',
        notarize: false,
      },
      afterSign: signing
        ? ({ appOutDir, packager }) =>
            notarizeArtifact(
              path.join(appOutDir, `${packager.appInfo.productFilename}.app`),
              signing.credentials,
            )
        : undefined,
      dmg: {
        artifactName: '${productName}-${version}-darwin-${arch}.${ext}',
        sign: Boolean(signing),
        writeUpdateInfo: false,
      },
    },
  });
  const dmg = artifacts.find((file) => file.endsWith('.dmg'));
  if (!dmg) throw new Error('打包没有生成 DMG。');
  if (signing) {
    await notarizeArtifact(dmg, signing.credentials);
    const destination = path.join(releaseDir, path.basename(dmg));
    await rename(dmg, destination);
    console.log(`公证安装包：${destination}`);
  } else {
    console.log(`本地安装包：${dmg}`);
  }
} finally {
  if (signing) await rm(output, { recursive: true, force: true });
}
