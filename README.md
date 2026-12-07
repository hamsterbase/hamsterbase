# HamsterBase

HamsterBase is a local-first library for saving and reading web pages. Libraries are end-to-end encrypted and can sync through any S3-compatible storage. This project contains the Web, macOS, Android, iOS and HarmonyOS apps and the folder library CLI.

## Requirements

- Node.js 22 or newer
- pnpm 10.14.0
- macOS with Xcode for the desktop and iOS apps, plus CocoaPods for iOS
- JDK and Android SDK for the Android app
- JDK and HarmonyOS Command Line Tools for the HarmonyOS app

## Install

```bash
pnpm install --frozen-lockfile
```

## Web

```bash
pnpm dev
pnpm build
```

`pnpm build` writes the web app to `dist/`, the Electron main process to `dist-electron/` and the CLI to `packages/cli/dist/`.

The macOS, Android and iOS apps bundle libsimple and the Jieba dictionaries for local full-text search. You can rebuild the precompiled libraries for macOS, Windows, Linux, Android and iOS on a Mac. [Supported architectures and build commands](packages/local-search/README.md)

## macOS

```bash
pnpm electron:dev
pnpm electron:pack
```

`pnpm electron:pack` builds an ad-hoc signed DMG in `release/local/` and a ZIP, ZIP block map and `latest-mac.yml` in `release/local/updates/darwin-<arch>/`. Automatic updates are disabled in local builds. Pass `--arch arm64` or `--arch x64` to choose the architecture.

`pnpm electron:pack --release` signs and notarizes the app and the DMG. It needs a Developer ID Application certificate in the keychain and notarization credentials in `electronPackEnv.json` or in environment variables with the same names:

- `APPLE_KEYCHAIN_PROFILE`, a profile created with `xcrun notarytool store-credentials`, or
- `NOTARIZE_APPLE_ID`, `NOTARIZE_APPLE_ID_PASSWORD` and `NOTARIZE_APPLE_TEAM_ID`.

Set `CSC_NAME` to pick a certificate when several are installed. The DMG is written to `release/HamsterBase-<version>-darwin-<arch>.dmg`, and the ZIP of the notarized app, its block map and the manifest are written to `release/updates/darwin-<arch>/`.

To enable software updates, set `HAMSTERBASE_MAC_UPDATE_URL` when packaging a signed release. Use the public HTTPS directory for that architecture (for example, `https://downloads.example.com/updates/darwin-arm64/`). Upload the ZIP and block map there before publishing the manifest. Use a SemVer version in `package.json`, such as `2026.12.300` for a December 3 release. Installed builds check only when a feed is configured and the app is in Applications. Choose **HamsterBase → Check for Updates…** in the macOS menu bar to check manually. The same menu controls automatic checks. When either check finds a new version, the library sidebar shows a notice with Install and Ignore. Choose Restart there when the download finishes.

## Android

```bash
pnpm android:build
pnpm android:release
```

`pnpm android:build` builds a debug APK. `pnpm android:release` builds a signed release APK and reads the signing key from the Gradle properties `hamsterbaseSigningStoreFile`, `hamsterbaseSigningStorePassword`, `hamsterbaseSigningKeyAlias` and `hamsterbaseSigningKeyPassword`.

To enable software update checks in a signed release APK, pass `-PhamsterbaseUpdateUrl=https://downloads.example.com/updates/android/latest.json` to Gradle and publish a JSON manifest with `{ "version": "YYYY.MM.DDNN", "url": "https://downloads.example.com/.../HamsterBase-YYYY.MM.DDNN-android.apk" }` on the same HTTPS origin. Users can check manually or turn off automatic checks in **Settings → About**.

## iOS

```bash
pnpm ios:build
pnpm ios:archive
```

`pnpm ios:build` builds the app for the iOS Simulator. To run on a device or archive, copy `ios/App/DevelopmentTeam.xcconfig.example` to `ios/App/DevelopmentTeam.xcconfig` and set your Apple Developer Team ID.

## HarmonyOS

With `JAVA_HOME` set to your JDK and the HarmonyOS Command Line Tools `bin/` directory on your `PATH`, build the debug HAP from this directory:

```bash
pnpm harmony:build
```

The HAP bundles the mobile app in ArkWeb and uses a JSBridge for native file and network access. Install `harmony/entry/build/default/outputs/default/entry-default-unsigned.hap` on a running HarmonyOS emulator with `hdc install -r`. For DevEco Studio, run `pnpm harmony:prepare` first, then open `harmony/` and run the `entry` module.

## CLI

```bash
pnpm --filter @hamsterbase/cli build
node packages/cli/bin/hamsterbase.mjs --help
```

The CLI reads and edits folder libraries offline. Its agent skill is in `packages/cli/skill/`.

## UI components

The app uses the published `@hamsterbase/ui` package. When `packages/ui/` is present, it contains the source of the exact version listed in `package.json`.

## License

HamsterBase is licensed under the GNU Affero General Public License v3.0 or later. See [LICENSE](LICENSE). Third-party code under `packages/hamsterbase-vendor/` keeps the license files in its own directory.
