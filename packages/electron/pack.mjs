import { notarize } from '@electron/notarize';
import { Arch, build, Platform } from 'electron-builder';
import { load } from 'js-yaml';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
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
const entitlements = path.join(project, 'packages/electron/entitlements.plist');
const pkg = JSON.parse(await readFile(path.join(project, 'package.json'), 'utf8'));
const version = /^\d{4}\.\d{2}\.\d{4}$/.test(pkg.version)
  ? pkg.version.split('.').map(Number).join('.')
  : pkg.version;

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
const feed = signing && process.env.HAMSTERBASE_MAC_UPDATE_URL;
if (feed) {
  const url = URL.parse(feed);
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('HAMSTERBASE_MAC_UPDATE_URL 需要不含凭据、查询参数和片段的 HTTPS 目录地址。');
  }
}
const releaseDir = path.join(project, 'release', signing ? '' : 'local');
const updateDir = path.join(releaseDir, 'updates', `darwin-${values.arch}`);
await mkdir(updateDir, { recursive: true });
const output = signing ? await mkdtemp(path.join(releaseDir, '.notarize-')) : updateDir;

try {
  const artifacts = await build({
    projectDir: project,
    targets: Platform.MAC.createTarget(['dmg', 'zip'], Arch[values.arch]),
    publish: 'never',
    config: {
      appId: 'com.electron.hamsterbase',
      extraMetadata: { version },
      artifactName: '${productName}-${version}-darwin-${arch}.${ext}',
      // 空地址仍生成可校验的本地清单。只有正式签名包会携带可用的更新源。
      publish: { provider: 'generic', url: feed || '', useMultipleRangeRequest: false },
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
        entitlements,
        entitlementsInherit: entitlements,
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
        sign: Boolean(signing),
        // DMG 随后还要装订公证票据。Squirrel.Mac 只使用已公证 .app 的 ZIP 及其差量文件。
        writeUpdateInfo: false,
      },
    },
  });
  const dmg = artifacts.find((file) => file.endsWith('.dmg'));
  const zip = artifacts.find((file) => file.endsWith('.zip'));
  const manifest = path.join(output, 'latest-mac.yml');
  if (!dmg || !zip || !artifacts.includes(zip + '.blockmap')) {
    throw new Error('打包没有生成完整的 DMG、ZIP 与 ZIP 差量文件。');
  }
  // builder 在收集 artifactPaths 之后才写清单，直接校验最终落盘的文件。
  const info = load(await readFile(manifest, 'utf8'));
  const filename = `${pkg.productName}-${version}-darwin-${values.arch}.zip`;
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(zip)) hash.update(chunk);
  const sha512 = hash.digest('base64');
  if (
    info.version !== version ||
    info.path !== filename ||
    info.files?.length !== 1 ||
    info.files[0].url !== filename ||
    info.sha512 !== sha512 ||
    info.files[0].sha512 !== sha512 ||
    path.basename(zip) !== filename
  ) {
    throw new Error('更新清单的版本、文件名或 SHA-512 与 ZIP 不匹配。');
  }
  if (signing) {
    await notarizeArtifact(dmg, signing.credentials);
    for (const file of [zip, zip + '.blockmap', manifest]) {
      await rename(file, path.join(updateDir, path.basename(file)));
    }
  }
  const destination = path.join(releaseDir, path.basename(dmg));
  await rename(dmg, destination);
  console.log(`安装包：${destination}\n更新产物：${updateDir}`);
} finally {
  if (signing) await rm(output, { recursive: true, force: true });
}
