# HamsterBase

HamsterBase is a local-first library for saving and reading web pages. Libraries are end-to-end encrypted and can sync through any S3-compatible storage. This project contains the Web, macOS, Android and iOS apps and the folder library CLI.

## Requirements

- Node.js 22 or newer
- pnpm 10.14.0
- macOS with Xcode for the desktop and iOS apps, plus CocoaPods for iOS
- JDK and Android SDK for the Android app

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

## macOS

```bash
pnpm electron:dev
pnpm electron:pack
```

`pnpm electron:pack` builds a local test DMG (ad-hoc signed, not notarized) for the current architecture in `release/local/`. Pass `--arch arm64` or `--arch x64` to choose the architecture.

`pnpm electron:pack --release` signs and notarizes the app and the DMG. It needs a Developer ID Application certificate in the keychain and notarization credentials in `electronPackEnv.json` or in environment variables with the same names:

- `APPLE_KEYCHAIN_PROFILE`, a profile created with `xcrun notarytool store-credentials`, or
- `NOTARIZE_APPLE_ID`, `NOTARIZE_APPLE_ID_PASSWORD` and `NOTARIZE_APPLE_TEAM_ID`.

Set `CSC_NAME` to pick a certificate when several are installed. The output is `release/HamsterBase-<version>-darwin-<arch>.dmg`.

## Android

```bash
pnpm android:build
pnpm android:bundle
```

`pnpm android:build` builds a debug APK. `pnpm android:bundle` builds a release AAB and reads the signing key from the Gradle properties `hamsterbaseSigningStoreFile`, `hamsterbaseSigningStorePassword`, `hamsterbaseSigningKeyAlias` and `hamsterbaseSigningKeyPassword`.

## iOS

```bash
pnpm ios:build
pnpm ios:archive
```

`pnpm ios:build` builds the app for the iOS Simulator. To run on a device or archive, copy `ios/App/DevelopmentTeam.xcconfig.example` to `ios/App/DevelopmentTeam.xcconfig` and set your Apple Developer Team ID.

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
